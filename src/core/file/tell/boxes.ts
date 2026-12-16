import { latin1, uint64be, viewOf } from "../bytes"
import type { ByteSource } from "../source"
import { bytesAt, type Rule } from "./rule"

/** The bytes a box starts with: its length in four bytes, then its type in four. */
const BOX_HEADER_BYTES = 8

/** The bytes a box starts with when its first length is 1: the length follows its type, in eight bytes. */
const LONG_HEADER_BYTES = 16

/** Where a box's type starts, after its length, and the bytes the type takes. */
const TYPE_OFFSET = 4
const TYPE_BYTES = 4

/** The first length of a box that gives its length in eight bytes, and of one that runs to the end of the file. */
const LONG_LENGTH = 1
const TO_END_LENGTH = 0

/** The most top-level boxes that are walked: a movie's `moov` lies among the first few. */
export const MAX_BOXES = 1024

/** The types a file of MP4 or of QuickTime starts with. */
const FIRST_TYPES: ReadonlySet<string> = new Set(["ftyp", "moov", "mdat", "free", "skip", "wide", "pnot"])

/** The box that holds a movie's tracks. A still picture in the same boxes has none. */
const MOVIE_TYPE = "moov"

/** The box that names what a file claims to be, where the file has one: its first. */
const BRAND_TYPE = "ftyp"

/**
 * The brand of a QuickTime file, the bytes a brand takes (the first four a `ftyp` box holds) and the bytes the box
 * holds at the least: the brand, then a version in four more.
 */
const QUICKTIME_BRAND = "qt  "
const BRAND_BYTES = 4
const LEAST_BRAND_BOX_BYTES = 8

/** Why a file of such boxes is none of the family, each as a sentence that holds no byte of it. */
const NO_MOVIE =
  "It has the boxes of an MP4 and no whole `moov` box among them: a still picture in those boxes (AVIF, HEIF) is not read, and neither is a movie that ends before the end of its `moov`."
const NO_BRAND = "It has the boxes of an MP4, and its `ftyp` box is too short to hold a brand."

/** One box of the top level of a file. */
export type Box = {
  /** Its four characters, one for each byte. */
  type: string
  /** Where it starts in the file. */
  start: number
  /** The bytes it says it takes, its header among them. */
  length: number
  /** The bytes of its header: its length and its type, in eight bytes or in sixteen. */
  header: number
  /** Set where the box gives no length of its own and runs to the end of the file, whatever length that is. */
  toEnd?: true
}

/**
 * The top-level boxes of a file, and how their walk ended: at the `end` of the file; `past_end`, when the last
 * box says it takes more bytes than the file holds; `broken`, when what follows is no box; or at the `limit`.
 */
export type Boxes = { boxes: Box[]; ended: "end" | "past_end" | "broken" | "limit" }

/**
 * Walks the top-level boxes from the first byte on, reading the few bytes each starts with and nothing a box
 * holds. A box of length 0 runs to the end of the file.
 */
export async function readBoxes(head: Uint8Array, source: ByteSource, limit = MAX_BOXES): Promise<Boxes> {
  const boxes: Box[] = []
  let at = 0
  while (at < source.size) {
    if (boxes.length === limit) return { boxes, ended: "limit" }
    const start = await bytesAt(head, source, at, LONG_HEADER_BYTES)
    if (start.length < BOX_HEADER_BYTES) return { boxes, ended: "broken" }
    const view = viewOf(start)
    const first = view.getUint32(0)
    const long = first === LONG_LENGTH
    let length: number | undefined = first
    if (first === TO_END_LENGTH) length = source.size - at
    else if (long) length = start.length < LONG_HEADER_BYTES ? undefined : uint64be(view, BOX_HEADER_BYTES)
    const least = long ? LONG_HEADER_BYTES : BOX_HEADER_BYTES
    if (length === undefined || length < least) return { boxes, ended: "broken" }
    const type = latin1(start, TYPE_OFFSET, TYPE_BYTES)
    boxes.push({ type, start: at, length, header: least, ...(first === TO_END_LENGTH ? { toEnd: true } : {}) })
    if (length > source.size - at) return { boxes, ended: "past_end" }
    at += length
  }
  return { boxes, ended: "end" }
}

/**
 * A file of boxes is an MP4 or a QuickTime when it starts as one does and holds a whole `moov` among its top-level
 * boxes: one the file ends inside holds no movie a program could read, and bytes that only start as a `moov` are
 * no movie at all. Which of the two it is, the brand of its first box tells: QuickTime by its own brand, or by
 * having no `ftyp` box, as files older than the brand do. A file of such boxes without a whole `moov`, or with a
 * `ftyp` that holds no brand, came close.
 */
export const boxes: Rule = async (head, source) => {
  if (head.length < BOX_HEADER_BYTES || !FIRST_TYPES.has(latin1(head, TYPE_OFFSET, TYPE_BYTES))) return undefined
  const walked = await readBoxes(head, source)
  const whole = ({ start, length }: Box) => length <= source.size - start
  if (!walked.boxes.some((box) => box.type === MOVIE_TYPE && whole(box))) return { almost: NO_MOVIE }
  const [first] = walked.boxes
  if (first?.type !== BRAND_TYPE) return { kind: "quicktime" }
  const brand = await bytesAt(head, source, first.header, BRAND_BYTES)
  if (first.length < first.header + LEAST_BRAND_BOX_BYTES || brand.length < BRAND_BYTES) return { almost: NO_BRAND }
  return { kind: latin1(brand, 0, BRAND_BYTES) === QUICKTIME_BRAND ? "quicktime" : "mp4" }
}
