import { ALPHA, BLUE, GREEN, OPAQUE, RGBA_BYTES, type Rgba } from "../pixels/rgba"
import { CHANNEL_BITS, COLOR_COUNT, type Rgb } from "./hex"

/** A color of a picture's opaque pixels, with how many of them have exactly it. */
export type CountedColor = { rgb: Rgb; pixels: number }

/**
 * The colors of a picture's opaque pixels: how many there are, and the `most` most common of them, the most
 * common first and of two as common the one whose number is lower.
 */
export function countColors(pixels: Rgba, most: number): { distinct: number; list: CountedColor[] } {
  const { width, height, data } = pixels
  const counts = new Uint32Array(COLOR_COUNT)
  const end = width * height * RGBA_BYTES
  // A picture holds tens of millions of pixels, so nothing is called and nothing is made for one of them.
  for (let at = 0; at < end; at += RGBA_BYTES) {
    if (data[at + ALPHA] !== OPAQUE) continue
    counts[(data[at]! << (2 * CHANNEL_BITS)) | (data[at + GREEN]! << CHANNEL_BITS) | data[at + BLUE]!]!++
  }
  let distinct = 0
  const list: CountedColor[] = []
  for (let rgb = 0; rgb < COLOR_COUNT; rgb++) {
    const count = counts[rgb]!
    if (count === 0) continue
    distinct++
    const last = list[most - 1]
    if (last !== undefined && count <= last.pixels) continue
    // The colors are met in rising order, so one goes in after every kept color that is at least as common.
    let at = list.length
    while (at > 0 && list[at - 1]!.pixels < count) at--
    list.splice(at, 0, { rgb, pixels: count })
    if (list.length > most) list.pop()
  }
  return { distinct, list }
}
