import { holds, latin1, viewOf } from "../bytes"
import type { ByteSource } from "../source"
import { delays } from "./animation"
import { cursorOf, type Cursor } from "./cursor"
import { unfit, within } from "./error"
import type { Animation, Transparency } from "./types"

/** How the frames of a WebP are coded: all with loss, all without, or some of each. */
export const WEBP_CODINGS = ["lossy", "lossless", "mixed"] as const

export type WebpCoding = (typeof WEBP_CODINGS)[number]

/** What the chunks of a WebP say. */
export type WebpHeader = {
  /** The sides of the canvas: of the picture, or of the area an animation's frames are placed on. */
  width: number
  height: number
  coding: WebpCoding
  transparency: Transparency
  /** The frames of an animated WebP as its frame chunks count them, and 1 for a still. */
  frames: number
  animation?: Animation
}

/** The bytes before the first chunk (`RIFF`, a length, `WEBP`), and where the length stands among them. */
const RIFF_START_BYTES = 12
const RIFF_LENGTH_OFFSET = 4

/** The bytes a chunk starts with: its four letters, then the length of what it holds. */
const CHUNK_START_BYTES = 8

/** The bytes of each chunk that are read. */
const LOSSY_BYTES = 10
const LOSSLESS_BYTES = 5
const EXTENDED_BYTES = 10
const ANIMATION_BYTES = 6
const FRAME_BYTES = 16

/** What the data of a lossy key frame holds after its three-byte tag, and the byte lossless data starts with. */
const LOSSY_TAG_BYTES = 3
const LOSSY_START_CODE = [0x9d, 0x01, 0x2a]
const LOSSLESS_MARK = 0x2f

/** The bits a side takes in the header of lossy and of lossless data. */
const SIDE_BITS = 0x3fff

/** The flags of an extended header: the file is animated, and it holds transparency. */
const ANIMATED_FLAG = 0x02
const ALPHA_FLAG = 0x10

/** The chunk that holds the transparency of lossy data, before that data. */
const TRANSPARENCY = "ALPH"

/** The parts of a second a frame's duration counts in: thousandths. */
const DURATION_PARTS = 1000

type Chunk = { type: string; length: number }

/** The bytes a chunk takes after its start: what it holds, and a byte more where that is of an odd length. */
function padded(chunk: Chunk): number {
  return chunk.length + (chunk.length % 2)
}

/**
 * The chunk at the cursor, which is left after the chunk's start. A chunk that says it runs past `end`, where its
 * container ends, does not fit: the file's own header puts the end there.
 */
async function nextChunk(cursor: Cursor, end: number): Promise<Chunk> {
  const start = await cursor.take(CHUNK_START_BYTES)
  const chunk = { type: latin1(start, 0, 4), length: viewOf(start).getUint32(4, true) }
  if (chunk.length > end - cursor.position) throw unfit("A chunk says it runs past the end of what holds it.")
  return chunk
}

/**
 * Moves past what is left of a chunk of which `taken` bytes were read. The byte that evens a chunk out is left
 * off by some writers at the very end of a file, and is passed only where it is there.
 */
function pass(cursor: Cursor, chunk: Chunk, taken = 0): void {
  const rest = chunk.length - taken
  cursor.skip(Math.min(padded(chunk) - taken, Math.max(rest, cursor.left)))
}

/** A whole number of three bytes, the smallest first. */
function uint24(view: DataView, offset: number): number {
  return view.getUint16(offset, true) + view.getUint8(offset + 2) * 65_536
}

type Coded = Pick<WebpHeader, "width" | "height" | "transparency"> & { coding: "lossy" | "lossless" }

/** What the first bytes of lossy picture data say: the sides of a key frame, which holds no transparency. */
function lossyOf(data: Uint8Array): Coded {
  if (data.length < LOSSY_BYTES || data[0]! & 1 || !holds(data, LOSSY_START_CODE, LOSSY_TAG_BYTES)) {
    throw unfit("Its lossy picture data does not start as a key frame does.")
  }
  const view = viewOf(data)
  const sides = { width: view.getUint16(6, true) & SIDE_BITS, height: view.getUint16(8, true) & SIDE_BITS }
  if (sides.width === 0 || sides.height === 0) throw unfit("Its lossy picture data gives a side of no pixels.")
  return { ...sides, coding: "lossy", transparency: "none" }
}

/** What the first bytes of lossless picture data say: the sides, and whether the picture uses its alpha. */
function losslessOf(data: Uint8Array): Coded {
  if (data.length < LOSSLESS_BYTES || data[0] !== LOSSLESS_MARK) {
    throw unfit("Its lossless picture data does not start as such data does.")
  }
  const bits = viewOf(data).getUint32(1, true)
  if (bits >>> 29 !== 0) throw unfit("Its lossless picture data is of a version that is not read.")
  return {
    width: (bits & SIDE_BITS) + 1,
    height: ((bits >>> 14) & SIDE_BITS) + 1,
    coding: "lossless",
    transparency: (bits >>> 28) & 1 ? "alpha_channel" : "none",
  }
}

/** The two kinds of picture data, each by the letters of its chunk, with the bytes that are read of it. */
const PICTURE_DATA: Readonly<Record<string, { bytes: number; read: (data: Uint8Array) => Coded }>> = {
  "VP8 ": { bytes: LOSSY_BYTES, read: lossyOf },
  VP8L: { bytes: LOSSLESS_BYTES, read: losslessOf },
}

/** Reads the start of a chunk of picture data, and leaves the cursor after the chunk. */
async function readData(cursor: Cursor, chunk: Chunk): Promise<Coded> {
  const { bytes, read } = PICTURE_DATA[chunk.type]!
  if (chunk.length > cursor.left) throw unfit("The file ends inside its picture data.")
  const taken = Math.min(bytes, chunk.length)
  const coded = read(await cursor.take(taken))
  pass(cursor, chunk, taken)
  return coded
}

/**
 * Reads one frame of an animation, the cursor standing after the start of its chunk: its duration in thousandths
 * of a second and how its data is coded. A frame is its header, the transparency of lossy data where it has any,
 * and then its picture data; one that holds no picture data within its own length is no frame.
 */
async function readFrame(
  cursor: Cursor,
  chunk: Chunk,
  number: number,
): Promise<{ duration: number; coding: Coded["coding"] }> {
  const start = cursor.position
  const end = start + chunk.length
  const empty = () => unfit(`Frame ${number} holds no picture data.`)
  if (chunk.length < FRAME_BYTES + CHUNK_START_BYTES) throw empty()
  const duration = uint24(viewOf(await cursor.take(FRAME_BYTES)), 12)
  let data = await nextChunk(cursor, end)
  if (data.type === TRANSPARENCY) {
    cursor.skip(padded(data))
    if (end - cursor.position < CHUNK_START_BYTES) throw empty()
    data = await nextChunk(cursor, end)
  }
  if (!(data.type in PICTURE_DATA)) throw empty()
  pass(cursor, chunk, cursor.position - start)
  return { duration, coding: data.type === "VP8L" ? "lossless" : "lossy" }
}

/**
 * Walks the chunks that follow an extended header, as far as the file's own header says they go: of a still up to
 * its picture data, of an animation every frame.
 */
async function readExtended(
  cursor: Cursor,
  end: number,
  animated: boolean,
): Promise<Pick<WebpHeader, "coding" | "frames" | "animation">> {
  const codings = new Set<Coded["coding"]>()
  const frames = delays()
  let loops: number | undefined
  while (cursor.left > 0 && end - cursor.position >= CHUNK_START_BYTES) {
    const part = animated ? `frame ${frames.frames + 1}` : "its picture data"
    const chunk = await within(part, () => nextChunk(cursor, end))
    if (!animated && chunk.type in PICTURE_DATA) return { coding: (await readData(cursor, chunk)).coding, frames: 1 }
    await within(part, async () => {
      if (animated && chunk.type === "ANIM" && chunk.length >= ANIMATION_BYTES) {
        loops = viewOf(await cursor.take(ANIMATION_BYTES)).getUint16(4, true)
        pass(cursor, chunk, ANIMATION_BYTES)
      } else if (animated && chunk.type === "ANMF") {
        const frame = await readFrame(cursor, chunk, frames.frames + 1)
        frames.count(frame.duration, DURATION_PARTS)
        codings.add(frame.coding)
      } else pass(cursor, chunk)
    })
  }
  if (!animated) throw unfit("It holds no picture data.")
  if (frames.frames === 0) throw unfit("Its header says it is animated, and it holds no frame.")
  const [coding] = codings.size === 1 ? [...codings] : ["mixed" as const]
  return { coding: coding!, frames: frames.frames, animation: frames.animation(loops) }
}

/**
 * Reads what a WebP's chunks say without decoding a pixel: the canvas, how its frames are coded and whether it can
 * hold transparency. Of an animated WebP it walks every chunk to count the frames and add their durations. The
 * length its first bytes give is where its chunks end: a file that ends before it was cut.
 */
export async function readWebp(head: Uint8Array, source: ByteSource, signal?: AbortSignal): Promise<WebpHeader> {
  const cursor = cursorOf(source, RIFF_START_BYTES, signal)
  const end = CHUNK_START_BYTES + viewOf(head).getUint32(RIFF_LENGTH_OFFSET, true)
  const first = await within("its first chunk", () => nextChunk(cursor, end))
  let header: WebpHeader
  if (first.type in PICTURE_DATA) header = { ...(await readData(cursor, first)), frames: 1 }
  else {
    if (first.type !== "VP8X" || first.length < EXTENDED_BYTES) {
      throw unfit("Its first chunk is neither picture data nor the extended header a WebP starts with.")
    }
    const extended = viewOf(await within("its extended header", () => cursor.take(EXTENDED_BYTES)))
    pass(cursor, first, EXTENDED_BYTES)
    const flags = extended.getUint8(0)
    header = {
      width: uint24(extended, 4) + 1,
      height: uint24(extended, 7) + 1,
      transparency: flags & ALPHA_FLAG ? "alpha_channel" : "none",
      ...(await readExtended(cursor, end, (flags & ANIMATED_FLAG) !== 0)),
    }
  }
  // One byte may be missing: the one that evens the last chunk out.
  if (end > source.size + 1) throw unfit("The file ends before the end its first bytes give, between two chunks.")
  return header
}
