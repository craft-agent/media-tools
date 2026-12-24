import { Buffer } from "node:buffer"
import { isToolError, ToolError } from "../errors"
import { abortError } from "../exec"
import { viewOf } from "../file/bytes"
import { HEADER_BYTES, PNG_COLOR_TYPE, PNG_SAMPLES } from "../file/picture/png"
import { sourceOfBytes } from "../file/source"
import { MAX_IMAGE_PIXELS, MAX_IMAGE_SIDE } from "./limits"
import { readPngPixels, type PngPixels } from "./png"
import { fileOf, type PngChunk } from "./png/chunks"
import { strongest, type Compress } from "./png/compress"
import { filtered } from "./png/filter"
import { pngLayoutOf, type WrittenColor } from "./png/layout"
import { RGBA_BYTES, type Rgba } from "./rgba"

/**
 * A PNG the package wrote: its bytes, and its pixels as they were read back from those bytes, with how the file
 * stores them.
 */
export type WrittenPng = { bytes: Uint8Array; pixels: PngPixels }

/** The bytes a side takes in a header, which starts with the width and then the height. */
const SIDE_BYTES = 4

/** Throws where these are no picture, which is the mistake of the tool that handed them. */
function refuseNoPicture({ width, height, data }: Rgba): void {
  const isSide = (side: number) => Number.isInteger(side) && side >= 1 && side <= MAX_IMAGE_SIDE
  const held =
    isSide(width) && isSide(height) && width * height <= MAX_IMAGE_PIXELS && data.length === width * height * RGBA_BYTES
  if (!held) {
    throw new ToolError(
      "internal_error",
      "What was to be written as a PNG is no picture of a size an image may have, with four bytes for each pixel.",
    )
  }
}

/** The data of the header chunk of a picture of this size, stored this way. */
function headerOf({ width, height }: Rgba, bits: number, color: WrittenColor): Uint8Array {
  const header = new Uint8Array(HEADER_BYTES)
  const view = viewOf(header)
  view.setUint32(0, width)
  view.setUint32(SIDE_BYTES, height)
  // The three bytes after these name the compression, the filtering and the one pass, and each is 0.
  header.set([bits, PNG_COLOR_TYPE[color]], 2 * SIDE_BYTES)
  return header
}

/**
 * The file of a picture, with how it stores a pixel. The rows it is made of are held no longer than this takes, so
 * they are not held while the file is read back.
 */
async function encoded(pixels: Rgba, signal: AbortSignal | undefined, compress: Compress) {
  const { color, bits, rows, rowLength, palette, transparency } = pngLayoutOf(pixels)
  const step = PNG_SAMPLES[color]
  let compressed: Uint8Array
  try {
    compressed = await compress(filtered(rows, pixels.height, rowLength, step, color !== "palette"), signal)
  } finally {
    // A call that was cancelled meanwhile is given its cancellation, whatever its compressor then gave or threw.
    if (signal?.aborted) throw abortError(signal)
  }
  const chunks: PngChunk[] = [{ type: "IHDR", data: headerOf(pixels, bits, color) }]
  if (palette !== undefined) chunks.push({ type: "PLTE", data: palette })
  if (transparency !== undefined) chunks.push({ type: "tRNS", data: transparency })
  chunks.push({ type: "IDAT", data: compressed }, { type: "IEND", data: new Uint8Array(0) })
  return { bytes: fileOf(chunks), bits, color }
}

/** The error of a file that does not read back as what was written, which is not kept. */
function lost(options?: { cause: unknown }): ToolError {
  return new ToolError(
    "internal_error",
    "A PNG the package wrote does not read back as the picture it was given, so the file is not kept.",
    options,
  )
}

/** The pixels of a file the package wrote. A file the reader refuses is one that is not kept. */
async function readBack(bytes: Uint8Array, signal?: AbortSignal): Promise<PngPixels> {
  try {
    return await readPngPixels(sourceOfBytes(bytes), signal)
  } catch (error) {
    if (isToolError(error)) throw lost({ cause: error })
    throw error
  }
}

/**
 * Writes a PNG of these pixels, with no program, and reads it back before it is given. It writes no file: the bytes
 * are the caller's to keep. The picture is stored as a palette, as red, green and blue or with its alpha, by what
 * its pixels hold, and every pixel reads back with the four bytes it was given, one that hides nothing too. Pixels
 * that are no picture, and a file that does not read back as them, throw `internal_error`, and a call that was
 * cancelled gives nothing. `compress` is the runtime's `zlib` at its strongest level unless another is handed.
 */
export async function writePng(
  pixels: Rgba,
  signal?: AbortSignal,
  compress: Compress = strongest,
): Promise<WrittenPng> {
  if (signal?.aborted) throw abortError(signal)
  refuseNoPicture(pixels)
  const { bytes, bits, color } = await encoded(pixels, signal, compress)
  const read = await readBack(bytes, signal)
  const { stored } = read
  const same =
    read.width === pixels.width &&
    read.height === pixels.height &&
    stored.bits === bits &&
    stored.color === color &&
    !stored.interlaced &&
    Buffer.compare(read.data, pixels.data) === 0
  if (!same) throw lost()
  return { bytes, pixels: read }
}
