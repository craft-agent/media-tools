import { ascii, holds, viewOf } from "./bytes"
import type { Kind } from "./kinds"
import type { ByteSource } from "./source"
import { MAX_BOXES, readBoxes } from "./tell/boxes"
import { readEbmlHeader, readEbmlLength } from "./tell/ebml"
import { bytesAt } from "./tell/rule"

/**
 * The length a file's container says the file has, for the kinds whose container says one: the bytes its
 * structure accounts for, or why it gives none. Beside the file's size it tells a file that ends early, with no
 * program: a container that declares more bytes than the file holds was cut. A length is given only where the
 * container states one: where its last part runs to wherever the file ends, it declares none.
 */
export type Declared = { bytes: number } | { absent: string }

/** Why a container declares no length, each as a sentence that holds no byte of the file. */
const BEFORE_LENGTH: Declared = { absent: "The header was written before the file's length was known." }
const NO_SUCH_LENGTH: Declared = { absent: "The header gives a length no file has." }
const NO_LONG_LENGTHS: Declared = {
  absent: "The header holds no lengths of 64 bits where a file of this form keeps them.",
}
const NO_SEGMENT: Declared = { absent: "No segment stands where the header ends." }

/** The bytes a RIFF file starts with before its form: `RIFF`, then its length without these eight bytes. */
const RIFF_START_BYTES = 8

/** The lengths a writer leaves in a RIFF header when it does not know the length yet. */
const RIFF_UNKNOWN: ReadonlySet<number> = new Set([0, 0xffff_ffff])

/**
 * How a RIFF file whose lengths take 64 bits starts, the chunk that holds those lengths and where it stands, the
 * bytes of the chunk that are read (its start, then the file's length in eight bytes), and the bytes the chunk
 * must say it holds for that length to be its own.
 */
const RF64 = ascii("RF64")
const LONG_LENGTHS = ascii("ds64")
const LONG_LENGTHS_OFFSET = 12
const LONG_LENGTHS_BYTES = 16
const LENGTH_BYTES = 8

/** What the upper half of a length in 64 bits counts. */
const UPPER_HALF = 4_294_967_296

/**
 * The identifier of the element that holds a Matroska document, the most bytes its length takes, the identifier
 * of an element that holds nothing and may stand before it, and how many of those are passed over.
 */
const SEGMENT_ID = [0x18, 0x53, 0x80, 0x67]
const MAX_LENGTH_BYTES = 8
const VOID_ID = 0xec
const MAX_VOIDS = 8

/** Where something of `length` bytes that starts at `start` ends, where that is a place a file can have. */
function endOf(start: number, length: number): Declared {
  const end = start + length
  return Number.isSafeInteger(end) ? { bytes: end } : NO_SUCH_LENGTH
}

/** What a WAV's header says its length is: the length after its first eight bytes, in 32 bits or in 64. */
function riffLength(head: Uint8Array): Declared {
  if (head.length < RIFF_START_BYTES) return { absent: "The file ends inside its header." }
  if (!holds(head, RF64)) {
    const length = viewOf(head).getUint32(4, true)
    return RIFF_UNKNOWN.has(length) ? BEFORE_LENGTH : endOf(RIFF_START_BYTES, length)
  }
  const long = head.subarray(LONG_LENGTHS_OFFSET, LONG_LENGTHS_OFFSET + LONG_LENGTHS_BYTES)
  if (long.length < LONG_LENGTHS_BYTES || !holds(long, LONG_LENGTHS)) return NO_LONG_LENGTHS
  // The chunk keeps its numbers the smallest part first, unlike a box.
  const view = viewOf(long)
  if (view.getUint32(4, true) < LENGTH_BYTES) return NO_LONG_LENGTHS
  const length = view.getUint32(12, true) * UPPER_HALF + view.getUint32(8, true)
  if (length === 0) return BEFORE_LENGTH
  return Number.isSafeInteger(length) ? endOf(RIFF_START_BYTES, length) : NO_SUCH_LENGTH
}

/**
 * What the boxes of an MP4 or a QuickTime file account for: where the last of them says it ends. A last box that
 * runs to the end of the file states no length, and neither do boxes that something follows which is no box:
 * that may be a box the file ends inside the first bytes of.
 */
async function boxesLength(head: Uint8Array, source: ByteSource): Promise<Declared> {
  const { boxes, ended } = await readBoxes(head, source)
  const last = boxes[boxes.length - 1]
  if (ended === "limit") {
    return { absent: `The file holds more than ${MAX_BOXES} top-level boxes, and no more are walked.` }
  }
  if (last === undefined) return { absent: "The file starts with no box." }
  if (ended === "broken") {
    return { absent: "What follows the last whole box is no box, so the boxes declare no length." }
  }
  if (last.toEnd) return { absent: "The last box runs to the end of the file, whatever length that is." }
  return endOf(last.start, last.length)
}

/**
 * What the segment of a Matroska or a WebM file says its length is. The segment follows the header, after the
 * elements that hold nothing, where a writer left any there.
 */
async function segmentLength(head: Uint8Array, source: ByteSource): Promise<Declared> {
  const header = readEbmlHeader(head)
  if (header === undefined) return { absent: "The header is not whole." }
  let at = header.end
  for (let passed = 0; passed <= MAX_VOIDS && Number.isSafeInteger(at) && at < source.size; passed++) {
    const start = await bytesAt(head, source, at, SEGMENT_ID.length + MAX_LENGTH_BYTES)
    if (holds(start, SEGMENT_ID)) {
      const length = readEbmlLength(start, SEGMENT_ID.length)
      if (length === undefined) return NO_SEGMENT
      if (length.unknown) {
        return { absent: "The segment's length is not known: the file was written as a stream." }
      }
      return endOf(at + SEGMENT_ID.length + length.bytes, length.value)
    }
    const padding = start[0] === VOID_ID ? readEbmlLength(start, 1) : undefined
    if (padding === undefined || padding.unknown) return NO_SEGMENT
    at += 1 + padding.bytes + padding.value
  }
  return NO_SEGMENT
}

/**
 * Reads the length a file's container declares. Undefined for a kind whose container declares none: an Ogg, a
 * FLAC, an MP3 and an AAC in ADTS are pages and frames one after another, and a picture's reader refuses one that
 * ends early.
 */
export async function declaredLength(kind: Kind, head: Uint8Array, source: ByteSource): Promise<Declared | undefined> {
  switch (kind) {
    case "mp4":
    case "quicktime":
      return boxesLength(head, source)
    case "wav":
      return riffLength(head)
    case "matroska":
    case "webm":
      return segmentLength(head, source)
    default:
      return undefined
  }
}
