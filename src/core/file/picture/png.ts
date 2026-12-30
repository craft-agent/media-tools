import { latin1, viewOf } from "../bytes"
import type { ByteSource } from "../source"
import { PNG_SIGNATURE } from "../tell/signatures"
import { delays } from "./animation"
import { cursorOf, type Cursor } from "./cursor"
import { unfit, within } from "./error"
import type { Animation, Transparency } from "./types"

/** How a PNG stores a pixel, by the color type its header gives. */
export const PNG_COLORS = ["gray", "rgb", "palette", "gray_alpha", "rgba"] as const

export type PngColor = (typeof PNG_COLORS)[number]

/** What the header of a PNG says, and the chunks before its picture data. */
export type PngHeader = {
  width: number
  height: number
  /** The bits of one sample of a pixel, or of an index into the palette. */
  bits: number
  color: PngColor
  /** Whether the rows are stored in seven passes. */
  interlaced: boolean
  transparency: Transparency
  /** The frames of an animated PNG as its control chunks count them, and 1 for a still. */
  frames: number
  animation?: Animation
}

/** The bytes a chunk starts with (its length, then its type) and ends with (a checksum of the rest). */
const CHUNK_START_BYTES = 8
const CHECKSUM_BYTES = 4

/** The bytes the data of each chunk that is read takes: the header, the animation's and a frame's control. */
export const HEADER_BYTES = 13
const ANIMATION_BYTES = 8
const CONTROL_BYTES = 26

/** The longest side a PNG can have: its header keeps a side in 31 bits. */
const MAX_SIDE = 2_147_483_647

/** The bytes one color of a palette takes. */
export const PALETTE_COLOR_BYTES = 3

/** The most colors a palette holds. */
export const PNG_PALETTE_COLORS = 256

/** The samples a PNG's pixel takes, by how it stores one. */
export const PNG_SAMPLES: Readonly<Record<PngColor, number>> = { gray: 1, rgb: 3, palette: 1, gray_alpha: 2, rgba: 4 }

/** The bytes a `tRNS` chunk takes for each sample of the one color it names, whatever the depth. */
export const MARK_SAMPLE_BYTES = 2

/** The color types a PNG can have, each with the bit depths it can have. */
const COLOR_TYPES: Readonly<Record<number, { color: PngColor; bits: readonly number[] }>> = {
  0: { color: "gray", bits: [1, 2, 4, 8, 16] },
  2: { color: "rgb", bits: [8, 16] },
  3: { color: "palette", bits: [1, 2, 4, 8] },
  4: { color: "gray_alpha", bits: [8, 16] },
  6: { color: "rgba", bits: [8, 16] },
}

/** The number a header gives each way of storing a pixel: its color type. */
export const PNG_COLOR_TYPE: Readonly<Record<PngColor, number>> = Object.fromEntries(
  Object.entries(COLOR_TYPES).map(([type, { color }]) => [color, Number(type)]),
) as Record<PngColor, number>

/** The parts of a second a frame's delay counts in where its control chunk names none. */
const DEFAULT_DELAY_PARTS = 100

type Chunk = { type: string; length: number }

async function nextChunk(cursor: Cursor): Promise<Chunk> {
  const start = await cursor.take(CHUNK_START_BYTES)
  return { length: viewOf(start).getUint32(0), type: latin1(start, 4, 4) }
}

/** The data of a chunk that must be `expected` bytes long; the cursor is left after the chunk's checksum. */
async function dataOf(cursor: Cursor, chunk: Chunk, expected: number, name: string): Promise<DataView> {
  if (chunk.length !== expected) throw unfit(`Its ${name} chunk is not the ${expected} bytes long that one is.`)
  const data = viewOf(await cursor.take(expected))
  cursor.skip(CHECKSUM_BYTES)
  return data
}

/**
 * Whether a `tRNS` chunk of this length marks transparency in a PNG of this color: a chunk of another length
 * marks none, as a decoder has it. A palette's takes a byte for each of its first colors, `palette` being the
 * colors of the palette before it; a gray and an RGB picture's names one color, in two bytes a sample; and a PNG
 * with a channel for its transparency has none.
 */
export function marksTransparency(color: PngColor, length: number, palette: number): boolean {
  if (color === "palette") return length >= 1 && length <= palette
  if (color === "gray" || color === "rgb") return length === PNG_SAMPLES[color] * MARK_SAMPLE_BYTES
  return false
}

/** How a PNG of this color can hold transparency, given whether a `tRNS` chunk before its data marks any. */
function transparencyOf(color: PngColor, marked: boolean): Transparency {
  if (color === "gray_alpha" || color === "rgba") return "alpha_channel"
  if (!marked) return "none"
  return color === "palette" ? "palette" : "color"
}

/**
 * Reads what a PNG's header says: its size, how it stores a pixel and whether it can hold transparency, from the
 * chunks before its picture data. Of an animated PNG it walks every chunk to its last, counting each frame whose
 * control chunk is followed by data and adding their delays; a still is read no further than the start of its
 * data. Nothing is decompressed.
 */
export async function readPng(source: ByteSource, signal?: AbortSignal): Promise<PngHeader> {
  const cursor = cursorOf(source, PNG_SIGNATURE.length, signal)
  const header = await within("its header chunk", async () => {
    const chunk = await nextChunk(cursor)
    if (chunk.type !== "IHDR") throw unfit("Its first chunk is not the header chunk a PNG starts with.")
    return dataOf(cursor, chunk, HEADER_BYTES, "header")
  })
  const width = header.getUint32(0)
  const height = header.getUint32(4)
  const bits = header.getUint8(8)
  const type = COLOR_TYPES[header.getUint8(9)]
  if (width === 0 || height === 0 || width > MAX_SIDE || height > MAX_SIDE) {
    throw unfit("Its header gives a side of no pixels, or of more than a PNG can have.")
  }
  if (type === undefined || !type.bits.includes(bits)) {
    throw unfit("Its header gives a color type and a bit depth that no PNG has together.")
  }
  if (header.getUint8(10) !== 0 || header.getUint8(11) !== 0 || header.getUint8(12) > 1) {
    throw unfit("Its header names a compression, a filter or an interlacing that no PNG has.")
  }

  let palette = 0
  let marked = false
  let counted: { frames: number; plays: number } | undefined
  const frames = delays()
  /** The delay of a frame whose control chunk was read and whose data was not met yet. */
  let control: { ticks: number; perSecond: number } | undefined
  const complete = () => {
    if (control !== undefined) frames.count(control.ticks, control.perSecond)
    control = undefined
  }
  const dataless = () => unfit(`Frame ${frames.frames + 1} has a control chunk and no data after it.`)
  for (let data = false; ;) {
    const chunk = await within(data ? "its picture data" : "the chunks before its picture data", () =>
      nextChunk(cursor),
    )
    const part = data ? "a chunk of its picture data" : "a chunk before its picture data"
    if (chunk.type === "IEND") {
      if (!data) throw unfit("It holds no picture data.")
      if (control !== undefined) throw dataless()
      await within("its last chunk", async () => cursor.skip(chunk.length + CHECKSUM_BYTES))
      break
    }
    if (chunk.type === "IDAT") {
      // A still is read no further: what follows its first data chunk says nothing of its header.
      if (counted === undefined) break
      data = true
      complete()
    } else if (chunk.type === "fdAT" && data) complete()
    else if (chunk.type === "PLTE" && !data) palette = Math.floor(chunk.length / PALETTE_COLOR_BYTES)
    else if (chunk.type === "tRNS" && !data) marked = marksTransparency(type.color, chunk.length, palette)
    else if (chunk.type === "acTL" && !data) {
      const animation = await within("its animation chunk", () => dataOf(cursor, chunk, ANIMATION_BYTES, "animation"))
      counted = { frames: animation.getUint32(0), plays: animation.getUint32(4) }
      continue
    } else if (chunk.type === "fcTL") {
      if (control !== undefined) throw dataless()
      const read = await within(`the control chunk of frame ${frames.frames + 1}`, () =>
        dataOf(cursor, chunk, CONTROL_BYTES, "frame control"),
      )
      control = { ticks: read.getUint16(20), perSecond: read.getUint16(22) || DEFAULT_DELAY_PARTS }
      continue
    }
    await within(part, async () => cursor.skip(chunk.length + CHECKSUM_BYTES))
  }

  const still = { width, height, bits, color: type.color, interlaced: header.getUint8(12) === 1 }
  const transparency = transparencyOf(type.color, marked)
  if (counted === undefined) return { ...still, transparency, frames: 1 }
  if (counted.frames === 0 || counted.frames !== frames.frames) {
    throw unfit(`Its animation chunk counts ${counted.frames} frames, and the file holds ${frames.frames}.`)
  }
  return { ...still, transparency, frames: frames.frames, animation: frames.animation(counted.plays) }
}
