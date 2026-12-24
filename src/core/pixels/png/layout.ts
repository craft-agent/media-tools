import { PALETTE_COLOR_BYTES, PNG_PALETTE_COLORS, PNG_SAMPLES, type PngColor } from "../../file/picture/png"
import { ALPHA, BLUE, GREEN, OPAQUE, RGBA_BYTES, type Rgba } from "../rgba"
import { BITS_PER_BYTE, BYTE_MASK, rowBytes } from "./passes"

/** How a PNG the package writes stores a pixel: three of the five ways a PNG has. */
export type WrittenColor = Extract<PngColor, "palette" | "rgb" | "rgba">

/** A picture as a PNG the package writes holds it. */
export type PngLayout = {
  color: WrittenColor
  /** The bits of one sample of a pixel, or of an index into the palette. */
  bits: number
  /** The bytes one row takes, without the byte of its filter. */
  rowLength: number
  /**
   * The rows one after another with nothing between them. They may be the picture's own bytes: nothing writes to
   * them.
   */
  rows: Uint8Array
  /** The data of the palette chunk of a picture stored as a palette: three bytes a color. */
  palette?: Uint8Array
  /**
   * The data of the transparency chunk: the alphas of the palette's first colors, where one of its colors is not
   * opaque.
   */
  transparency?: Uint8Array
}

/** What one pass over a picture's pixels counts: its colors, and which of them each pixel holds. */
type Count = {
  /** The colors, each as the number its four bytes make, in the order the picture first holds them. */
  colors: number[]
  /** For each pixel, where its color stands among them. */
  indexes: Uint8Array
  /** The first pixel of a color more than a palette holds, where there is one: the count stops there. */
  past?: number
}

/** Counts a picture's colors, row by row from the top, no further than one more than a palette holds. */
function countColors({ width, height, data }: Rgba): Count {
  const found = new Map<number, number>()
  const indexes = new Uint8Array(width * height)
  /** The color of the pixel before, so a run of one color is looked up once. */
  let last: number | undefined
  let index = 0
  for (let pixel = 0, at = 0; pixel < indexes.length; pixel++, at += RGBA_BYTES) {
    const color = ((data[at] << 24) | (data[at + GREEN] << 16) | (data[at + BLUE] << 8) | data[at + ALPHA]) >>> 0
    if (color !== last) {
      let known = found.get(color)
      if (known === undefined) {
        if (found.size === PNG_PALETTE_COLORS) return { colors: [...found.keys()], indexes, past: pixel }
        known = found.size
        found.set(color, known)
      }
      last = color
      index = known
    }
    indexes[pixel] = index
  }
  return { colors: [...found.keys()], indexes }
}

/** Whether a color, as the number its four bytes make, hides what lies under it. */
const isOpaque = (color: number) => (color & BYTE_MASK) === OPAQUE

/** Whether every pixel from `from` on hides what lies under it. */
function opaqueFrom({ data }: Rgba, from: number): boolean {
  for (let at = from * RGBA_BYTES + ALPHA; at < data.length; at += RGBA_BYTES) {
    if (data[at] !== OPAQUE) return false
  }
  return true
}

/** The fewest bits of an index, of those a PNG has, that tell this many colors apart. */
function indexBits(colors: number): number {
  let bits = 1
  while (1 << bits < colors) bits *= 2
  return bits
}

/** A picture of no more colors than a palette holds, as a palette and an index into it for each pixel. */
function paletteLayout({ width, height }: Rgba, { colors, indexes }: Count): PngLayout {
  const clear = colors.filter((color) => !isOpaque(color))
  const ordered = [...clear, ...colors.filter(isOpaque)]
  /** Where each color stands in the palette, by where it stands in the count. */
  const places = Uint8Array.from(colors, (color) => ordered.indexOf(color))
  const palette = new Uint8Array(ordered.length * PALETTE_COLOR_BYTES)
  ordered.forEach((color, place) => {
    palette.set([color >>> 24, color >>> 16, color >>> 8], place * PALETTE_COLOR_BYTES)
  })
  const bits = indexBits(ordered.length)
  const rowLength = rowBytes(width, PNG_SAMPLES.palette, bits)
  const rows = new Uint8Array(rowLength * height)
  for (let y = 0, pixel = 0; y < height; y++) {
    const start = y * rowLength
    for (let x = 0; x < width; x++, pixel++) {
      const bit = x * bits
      const shift = BITS_PER_BYTE - bits - (bit % BITS_PER_BYTE)
      rows[start + Math.floor(bit / BITS_PER_BYTE)] |= places[indexes[pixel]] << shift
    }
  }
  const transparency = clear.length > 0 ? Uint8Array.from(clear, (color) => color & BYTE_MASK) : undefined
  return { color: "palette", bits, rowLength, rows, palette, transparency }
}

/** A picture of opaque pixels as the red, the green and the blue of each. */
function rgbLayout({ width, height, data }: Rgba): PngLayout {
  const samples = PNG_SAMPLES.rgb
  const rows = new Uint8Array(width * height * samples)
  for (let from = 0, to = 0; to < rows.length; from += RGBA_BYTES, to += samples) {
    rows[to] = data[from]
    rows[to + GREEN] = data[from + GREEN]
    rows[to + BLUE] = data[from + BLUE]
  }
  return { color: "rgb", bits: BITS_PER_BYTE, rowLength: width * samples, rows }
}

/**
 * How a PNG the package writes holds a picture: as a palette where it has no more colors than one holds, a color
 * being a pixel's four bytes; else as red, green and blue where every pixel is opaque; else as the pixels are.
 * The palette lists the colors that are not opaque first, each group in the order the picture first holds them.
 */
export function pngLayoutOf(pixels: Rgba): PngLayout {
  const count = countColors(pixels)
  if (count.past === undefined) return paletteLayout(pixels, count)
  if (count.colors.every(isOpaque) && opaqueFrom(pixels, count.past)) return rgbLayout(pixels)
  return { color: "rgba", bits: BITS_PER_BYTE, rowLength: pixels.width * RGBA_BYTES, rows: pixels.data }
}
