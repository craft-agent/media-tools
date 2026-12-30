import { constants, inflateSync } from "node:zlib"
import { ToolError } from "../errors"
import { abortError } from "../exec"
import { EndOfFile } from "../file/picture/cursor"
import { PictureError, unfit } from "../file/picture/error"
import {
  marksTransparency,
  PALETTE_COLOR_BYTES,
  PNG_PALETTE_COLORS,
  PNG_SAMPLES,
  readPng,
  type PngColor,
  type PngHeader,
} from "../file/picture/png"
import { MAX_READ_BYTES, sourceOfBytes, type ByteSource } from "../file/source"
import { refuseLargeFile, refuseLargePicture } from "./limits"
import { chunksOf } from "./png/chunks"
import { expand, type PngStore } from "./png/expand"
import { dataBytes, passesOf, rowBytes } from "./png/passes"
import { unfilter } from "./png/unfilter"
import { RGBA_BYTES, type Rgba } from "./rgba"

/** A PNG's pixels, with how the file stores them. */
export type PngPixels = Rgba & {
  stored: { bits: number; color: PngColor; interlaced: boolean }
  /** Whether each sample was read by its upper byte, as one of 16 bits is. */
  upperByte: boolean
  /** Whether the file holds an animation, of which the still picture was read. */
  animated: boolean
  /** The frames the file's header counts: 1 for a still. */
  frames: number
}

/** The bits of a sample that is read by its upper byte. */
const UPPER_BYTE_BITS = 16

/** What is wrong with picture data that `zlib` refuses, by the code of its error. */
const INFLATE_FAILURES: Readonly<Record<string, string>> = {
  ERR_BUFFER_TOO_LARGE: "Its picture data holds more bytes than its header's size takes.",
  Z_BUF_ERROR: "Its picture data ends before its compressed stream does.",
}

/** The error of a file that starts as a PNG and does not go on as one, with what is wrong. */
function refused(wrong: string): ToolError {
  return new ToolError(
    "invalid_argument",
    `The file starts as a PNG does and does not go on as one, so none of its pixels are read. ${wrong}`,
  )
}

/**
 * The whole of a file in bytes of the reader's own, by reads no longer than one read may be. A call that was
 * cancelled while bytes were read goes no further, the last of them too.
 */
async function wholeOf(source: ByteSource, signal?: AbortSignal): Promise<Uint8Array> {
  const file = new Uint8Array(source.size)
  for (let at = 0; at < file.length;) {
    const wanted = Math.min(MAX_READ_BYTES, file.length - at)
    const bytes = await source.read(at, wanted)
    if (signal?.aborted) throw abortError(signal)
    if (bytes.length < wanted) throw new EndOfFile()
    file.set(bytes, at)
    at += wanted
  }
  return file
}

/** The colors a `tRNS` chunk can mark transparency in: those with no channel of their own for it. */
const MARKABLE: ReadonlySet<PngColor> = new Set(["gray", "rgb", "palette"])

/**
 * The palette, the transparency and the compressed picture data of a PNG of this color, from its chunks. The
 * bytes of the file are the reader's own to change: the picture data of chunks after the first is moved to
 * where the data before it ends, over bytes of chunks that were read, so data in very many chunks takes no
 * memory beside the file.
 */
function contentsOf(file: Uint8Array, color: PngColor) {
  let palette: Uint8Array | undefined
  let transparency: Uint8Array | undefined
  let marked = false
  /** Where the picture data that was met lies in the file, as one run of bytes. */
  let data: { start: number; end: number } | undefined
  let ended = false
  for (const chunk = chunksOf(file); chunk.next();) {
    const length = chunk.end - chunk.start
    if (chunk.type === "IDAT") {
      if (ended) throw unfit("Its picture data is not in chunks that follow one another.")
      if (data === undefined) data = { start: chunk.start, end: chunk.end }
      else {
        file.copyWithin(data.end, chunk.start, chunk.end)
        data.end += length
      }
    } else if (data !== undefined) ended = true
    else if (chunk.type === "PLTE" && color === "palette") {
      const whole = length % PALETTE_COLOR_BYTES === 0
      if (!whole || length < PALETTE_COLOR_BYTES || length > PNG_PALETTE_COLORS * PALETTE_COLOR_BYTES) {
        throw unfit("Its palette is not from 1 to 256 colors of three bytes each.")
      }
      if (palette !== undefined) throw unfit("It holds more than one palette.")
      palette = file.subarray(chunk.start, chunk.end)
    } else if (chunk.type === "tRNS" && MARKABLE.has(color)) {
      // Which of two would count is not the file's to leave open.
      if (marked) throw unfit("It holds more than one transparency chunk before its picture data.")
      marked = true
      const colors = (palette?.length ?? 0) / PALETTE_COLOR_BYTES
      // Whether a chunk marks any is told by its length as the header read tells it, so the two say the same.
      if (marksTransparency(color, length, colors)) transparency = file.subarray(chunk.start, chunk.end)
    }
  }
  if (color === "palette" && palette === undefined) {
    throw unfit("It stores an index into a palette and holds no palette before its picture data.")
  }
  if (data === undefined) throw unfit("It holds no picture data.")
  return { palette, transparency, compressed: file.subarray(data.start, data.end) }
}

/**
 * The picture data inflated, which must be just the `expected` bytes. It is inflated into one run of a byte more
 * than that, which holds all that may come: in runs of the usual size the bytes would be held twice, once in
 * their runs and once put together.
 */
function inflated(compressed: Uint8Array, expected: number): Uint8Array {
  let bytes: Uint8Array
  try {
    const chunkSize = Math.max(constants.Z_MIN_CHUNK, expected + 1)
    bytes = inflateSync(compressed, { maxOutputLength: expected, chunkSize })
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? ""
    throw unfit(INFLATE_FAILURES[code] ?? "Its picture data is not the compressed stream a PNG holds.")
  }
  if (bytes.length < expected) throw unfit("Its picture data holds fewer bytes than its header's size takes.")
  return bytes
}

/**
 * The pixels of a PNG held whole in memory, in bytes that are the reader's own to change. `header` is what the
 * header of these bytes says, and fits a read.
 */
function pixelsOf(file: Uint8Array, header: PngHeader): Uint8Array {
  const { width, height, bits, color, interlaced } = header
  const { palette, transparency, compressed } = contentsOf(file, color)
  const store: PngStore = { bits, color, palette, transparency }
  const channels = PNG_SAMPLES[color]
  const passes = passesOf(width, height, interlaced)
  const rows = inflated(compressed, dataBytes(passes, channels, bits))
  const picture = { width, height, data: new Uint8Array(width * height * RGBA_BYTES) }
  let offset = 0
  for (const pass of passes) {
    // A row of one pixel is the bytes a pixel takes, and 1 where it takes less than one.
    unfilter(rows, offset, pass.height, rowBytes(pass.width, channels, bits), rowBytes(1, channels, bits))
    expand(rows, offset, pass, store, picture)
    offset += dataBytes([pass], channels, bits)
  }
  return picture.data
}

/** What a read of a PNG threw, as the caller is told it: a file that does not fit itself is refused. */
function told(error: unknown): unknown {
  if (error instanceof PictureError) return refused(error.message)
  if (error instanceof EndOfFile) return refused("The file became shorter while it was read.")
  return error
}

/**
 * Reads what the header of a PNG says, and none of its pixels. A header that does not fit its file is refused as the
 * read of the pixels refuses it.
 */
export async function readPngHeader(source: ByteSource, signal?: AbortSignal): Promise<PngHeader> {
  try {
    return await readPng(source, signal)
  } catch (error) {
    throw told(error)
  }
}

/**
 * Reads the pixels of a PNG, with no program: of every color type and depth the format has, in one pass or in
 * seven, as 8-bit RGBA. Of an animated PNG it reads the still picture. A file larger than a read holds is refused
 * before any of it is read, and a picture larger than one on its header, before the file is read whole. So is a
 * file that does not fit itself, naming what is wrong: each chunk is held against its checksum, and the picture
 * data must inflate to just the bytes the header's size takes. The pixels, and what is said of how the file
 * stores them, are of one read of the file.
 */
export async function readPngPixels(source: ByteSource, signal?: AbortSignal): Promise<PngPixels> {
  if (signal?.aborted) throw abortError(signal)
  refuseLargeFile(source.size)
  try {
    refuseLargePicture(await readPng(source, signal))
    const file = await wholeOf(source, signal)
    // The header is read again from the bytes the pixels come from: the file may have changed since the first read.
    const header = await readPng(sourceOfBytes(file), signal)
    refuseLargePicture(header)
    // Nothing is waited for from here on, so a call that was cancelled before its pixels were read gives none.
    if (signal?.aborted) throw abortError(signal)
    const data = pixelsOf(file, header)
    const { width, height, bits, color, interlaced } = header
    return {
      width,
      height,
      data,
      stored: { bits, color, interlaced },
      upperByte: bits === UPPER_BYTE_BITS,
      animated: header.animation !== undefined,
      frames: header.frames,
    }
  } catch (error) {
    throw told(error)
  }
}
