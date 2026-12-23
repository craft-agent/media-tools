import { ToolError } from "../../errors"
import { ascii, holds, uint64le, viewOf } from "../../file/bytes"
import type { ByteSource } from "../../file/source"
import { refuseLargeStream, refuseLongSound } from "../limits"
import type { SampleStore } from "../sound"
import { NAMED_FORMAT_BYTES, formatOf, isRead, storeOf, type Format } from "./format"
import { damagedWav, readWhole, throwIfStopped } from "./read"

/** What a WAV's header says of the samples the file holds, where the package reads them itself. */
export type WavHeader = {
  /** Samples a second. */
  rate: number
  channels: number
  /** How a sample is stored: whole numbers by the bits the header says are valid, or floating point. */
  store: SampleStore
  /** The bits a sample takes in the file: 8, 16, 24, 32 or 64. */
  containerBits: number
  /** The channels the header names, as the bits of its mask, where it is of the form that names them and names any. */
  mask?: number
  /** Where the samples start in the file, and how many frames of them it holds. */
  dataStart: number
  frames: number
}

/** A WAV whose samples are coded in a way the package does not read itself, by the number its header gives the coding. */
export type OtherCoding = { coding: number }

/** The names a WAV and its chunks start with. */
const RIFF = ascii("RIFF")
const RF64 = ascii("RF64")
const WAVE = ascii("WAVE")
const FORMAT = ascii("fmt ")
const DATA = ascii("data")
const LONG_LENGTHS = ascii("ds64")

/** The bytes a file starts with before its chunks, and those a chunk starts with: its name, then its length. */
const FILE_START_BYTES = 12
const CHUNK_START_BYTES = 8

/** The most chunks that are walked before the samples, and after them. */
const MAX_CHUNKS = 4096

/**
 * The bytes a `ds64` chunk starts with: the lengths, of 64 bits, of the file, of its samples and of its frames. The
 * second of them is read.
 */
const LONG_LENGTHS_BYTES = 24
const SAMPLES_LENGTH_OFFSET = 8

/** The length of 32 bits that stands for one that is not there: unknown, or kept in 64 bits. */
const NO_LENGTH = 0xffff_ffff

/** The lengths a writer leaves in a RIFF header when it does not know the length yet. */
const RIFF_UNKNOWN: ReadonlySet<number> = new Set([0, NO_LENGTH])

/** The refusal of a file that does not start as a WAV does. */
function notAWav(): ToolError {
  return new ToolError(
    "invalid_argument",
    "The file does not start as a WAV does, with RIFF or RF64, a length and WAVE, so none of its samples are read.",
  )
}

/** Reads the eight bytes a chunk before the samples starts with, at `at`, which the file has to hold. */
async function readChunkStart(source: ByteSource, at: number, signal?: AbortSignal): Promise<Uint8Array> {
  if (at >= source.size) throw damagedWav("The file holds no data chunk, where its samples would stand.")
  if (at + CHUNK_START_BYTES > source.size) {
    throw damagedWav("The file ends inside the first eight bytes of a chunk, before its samples.")
  }
  return readWhole(source, at, CHUNK_START_BYTES, signal)
}

/** Refuses a chunk before the samples whose `size` bytes from `content` on are not all in the file. */
function refuseCutChunk(content: number, size: number, fileSize: number): void {
  if (content + size > fileSize) throw damagedWav("A chunk before the samples runs past the end of the file.")
}

/** Where the chunk after one of `size` bytes from `content` on starts: an odd length is followed by a byte of padding. */
function nextChunk(content: number, size: number): number {
  return content + size + (size % 2)
}

/** What the `ds64` chunk of an RF64 file gives: the length of the samples, where it is one a file can have, and where the next chunk starts. */
type LongLengths = { samples: number | undefined; next: number }

/**
 * Reads the first chunk of an RF64 file, which is the `ds64` chunk that holds its lengths. A second reader looks
 * for that chunk nowhere else.
 */
async function readLongLengths(source: ByteSource, signal?: AbortSignal): Promise<LongLengths> {
  const chunk = await readChunkStart(source, FILE_START_BYTES, signal)
  if (!holds(chunk, LONG_LENGTHS)) {
    throw damagedWav("The file is an RF64 file, and its first chunk is not the ds64 chunk that holds its lengths.")
  }
  const content = FILE_START_BYTES + CHUNK_START_BYTES
  const size = viewOf(chunk).getUint32(4, true)
  refuseCutChunk(content, size, source.size)
  if (size < LONG_LENGTHS_BYTES) {
    throw damagedWav(`The ds64 chunk has ${size} bytes, fewer than the ${LONG_LENGTHS_BYTES} its lengths take.`)
  }
  const view = viewOf(await readWhole(source, content, LONG_LENGTHS_BYTES, signal))
  return { samples: uint64le(view, SAMPLES_LENGTH_OFFSET), next: nextChunk(content, size) }
}

/**
 * The length of the samples of an RF64 file: the one its `ds64` chunk gives, which a length the `data` chunk gives
 * of its own has to be.
 */
function longLengthOf(size: number, kept: number | undefined): number {
  if (kept === undefined) throw damagedWav("The ds64 chunk gives a length of the samples that no file has.")
  if (size !== NO_LENGTH && size !== kept) {
    throw damagedWav(
      `The data chunk says it holds ${size} bytes and the ds64 chunk ${kept}, and two readers would not agree on which of them counts.`,
    )
  }
  return kept
}

/**
 * The bytes the samples of a `data` chunk of `size` take from `content` on, which the file has to hold; undefined
 * where they run to the end of the file, as a writer that did not know the length of a RIFF file leaves them. A
 * length a second reader would not take is refused.
 */
function samplesLengthOf(
  size: number,
  content: number,
  fileSize: number,
  fileLength: number,
  longLengths: LongLengths | undefined,
): number | undefined {
  if (longLengths === undefined) {
    if (size === NO_LENGTH || (size === 0 && RIFF_UNKNOWN.has(fileLength))) return undefined
    if (size === 0 && content < fileSize) {
      throw damagedWav(
        "The data chunk says it holds no bytes and bytes follow it, and two readers would not agree on whether those are samples.",
      )
    }
  }
  const length = longLengths === undefined ? size : longLengthOf(size, longLengths.samples)
  const available = fileSize - content
  if (length > available) {
    throw damagedWav(`The samples are said to take ${length} bytes, and the file has ${available} after their start.`)
  }
  return length
}

/**
 * Walks the chunks that follow the samples, from `from` on, and refuses a second `data` chunk. What follows the
 * samples is not otherwise judged: the walk ends where no whole start of a chunk is left.
 */
async function refuseSecondData(source: ByteSource, from: number, signal?: AbortSignal): Promise<void> {
  let at = from
  for (let walked = 0; at + CHUNK_START_BYTES <= source.size; walked++) {
    if (walked === MAX_CHUNKS) {
      throw damagedWav(`More than ${MAX_CHUNKS.toLocaleString("en-US")} chunks follow the samples.`)
    }
    const chunk = await readWhole(source, at, CHUNK_START_BYTES, signal)
    if (holds(chunk, DATA)) {
      throw damagedWav(
        "A second data chunk follows the first, and two readers would not agree on which of them holds the samples.",
      )
    }
    at = nextChunk(at + CHUNK_START_BYTES, viewOf(chunk).getUint32(4, true))
  }
}

/**
 * The header of `bytes` of samples of a format the package reads, held to the bytes of their frames and to the
 * limits of a read.
 */
function headerOf(format: Format, dataStart: number, bytes: number): WavHeader {
  const { channels, rate, blockAlign, bits, validBits, mask } = format
  if (blockAlign !== (channels * bits) / 8) {
    throw damagedWav(
      `The fmt chunk gives ${blockAlign} as the bytes of a frame, which its ${channels} for the channels and ${bits} for the bits of a sample do not make.`,
    )
  }
  if (validBits !== undefined && validBits > bits) {
    throw damagedWav(`The fmt chunk gives more valid bits of a sample, ${validBits}, than a sample takes, ${bits}.`)
  }
  if (bytes % blockAlign !== 0) {
    throw damagedWav(`The samples take ${bytes} bytes, which is no whole number of frames of ${blockAlign}.`)
  }
  const frames = bytes / blockAlign
  refuseLargeStream({ channels, rate })
  refuseLongSound(frames * channels)
  return { rate, channels, store: storeOf(format), containerBits: bits, ...(mask ? { mask } : {}), dataStart, frames }
}

/**
 * Reads the header of a WAV: walks its chunks up to the samples, reading of each no more than it takes, and where
 * the samples' length is known those that follow them. A file that does not go on as a WAV does, or whose samples a
 * second reader would take otherwise, is refused, whatever its coding. A coding the package does not read is no
 * refusal: its number is given, and nothing is judged of how its samples lie. One it reads is held to the limits of
 * a read.
 */
export async function readWavHeader(source: ByteSource, signal?: AbortSignal): Promise<WavHeader | OtherCoding> {
  throwIfStopped(signal)
  if (source.size < FILE_START_BYTES) throw notAWav()
  const start = await readWhole(source, 0, FILE_START_BYTES, signal)
  const long = holds(start, RF64)
  if (!(long || holds(start, RIFF)) || !holds(start, WAVE, 8)) throw notAWav()
  const fileLength = viewOf(start).getUint32(4, true)

  const longLengths = long ? await readLongLengths(source, signal) : undefined

  let format: Format | undefined
  let at = longLengths?.next ?? FILE_START_BYTES
  // The `ds64` chunk was walked where there is one.
  for (let walked = long ? 1 : 0; ; walked++) {
    const chunk = await readChunkStart(source, at, signal)
    const size = viewOf(chunk).getUint32(4, true)
    const content = at + CHUNK_START_BYTES

    if (holds(chunk, DATA)) {
      if (format === undefined) {
        throw damagedWav("No fmt chunk, which says how the samples are stored, comes before the data chunk.")
      }
      const length = samplesLengthOf(size, content, source.size, fileLength, longLengths)
      if (length !== undefined) await refuseSecondData(source, nextChunk(content, length), signal)
      if (!isRead(format)) return { coding: format.coding }
      return headerOf(format, content, length ?? source.size - content)
    }

    if (walked === MAX_CHUNKS) {
      throw damagedWav(`More than ${MAX_CHUNKS.toLocaleString("en-US")} chunks stand before the samples.`)
    }
    refuseCutChunk(content, size, source.size)
    if (holds(chunk, FORMAT)) {
      if (format !== undefined) {
        throw damagedWav(
          "A second fmt chunk stands before the samples, and two readers would not agree on which of them counts.",
        )
      }
      format = formatOf(await readWhole(source, content, Math.min(size, NAMED_FORMAT_BYTES), signal), size)
    }
    at = nextChunk(content, size)
  }
}
