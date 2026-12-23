import { ALPHA, BLUE, GREEN, OPAQUE, RGBA_BYTES, type Rgba } from "../pixels/rgba"
import { CHANNEL_MAX, channelsOf, rgbOf, type Rgb } from "./hex"

/** How far the pixels that show are from a palette. */
export type PaletteMeasure = {
  /** The opaque pixels whose color matches no color of the palette. */
  opaque: number
  /** The partly transparent pixels whose color matches no color of the palette. */
  partial: number
  /** The first pixel, row by row, that is furthest from the palette; none where no pixel shows. */
  largest?: { distance: number; x: number; y: number; rgb: Rgb }
}

/**
 * The side of the cube the distances are kept in: every value of a channel, and a border of one cell on either
 * side, so that every color has all its neighbors.
 */
const SIDE = CHANNEL_MAX + 3

/** How far a cell is from the next one along red; along blue it is the next cell. */
const RED_STEP = SIDE * SIDE

/** How far a cell is from the next one along green. */
const GREEN_STEP = SIDE

/** Where the color of no red, no green and no blue stands in the cube, inside its border. */
const FIRST = RED_STEP + GREEN_STEP + 1

/**
 * Walks the cube once, forward in rising order of red, then green, then blue, or back in falling order. A color
 * that is none of the palette's takes one more than the least distance among the thirteen neighbors the walk met
 * before it, where that is less than what it has: the nine of the plane before, the three of the row before, and
 * the cell before.
 */
function sweep(cube: Uint8Array, forward: boolean): void {
  const step = forward ? 1 : -1
  const start = forward ? 0 : CHANNEL_MAX
  const stop = forward ? CHANNEL_MAX + 1 : -1
  const plane = step * RED_STEP
  const row = step * GREEN_STEP
  for (let red = start; red !== stop; red += step) {
    for (let green = start; green !== stop; green += step) {
      let at = FIRST + red * RED_STEP + green * GREEN_STEP + start
      for (let blue = start; blue !== stop; blue += step, at += step) {
        const own = cube[at]!
        if (own === 0) continue
        const before = at - plane
        const nearest = Math.min(
          cube[before - row - step]!,
          cube[before - row]!,
          cube[before - row + step]!,
          cube[before - step]!,
          cube[before]!,
          cube[before + step]!,
          cube[before + row - step]!,
          cube[before + row]!,
          cube[before + row + step]!,
          cube[at - row - step]!,
          cube[at - row]!,
          cube[at - row + step]!,
          cube[at - step]!,
        )
        if (nearest + 1 < own) cube[at] = nearest + 1
      }
    }
  }
}

/**
 * The distance of every color from a palette, as the cube of colors with a border: the least, over the palette's
 * colors, of the largest difference of a channel.
 *
 * Two colors that differ by a level at most in each channel are neighbors, and the largest difference of a channel
 * between two colors is the fewest steps from neighbor to neighbor that lead from one to the other. So the cube is
 * walked twice, as a distance transform walks a picture: forward, and then back. That looks at 26 neighbors of
 * each of 16.7 million colors whatever the palette and the picture hold, where taking the palette's colors one by
 * one for each color of a picture takes 256 looks at each, and a picture has up to 16.7 million.
 */
function distancesFrom(palette: readonly Rgb[]): Uint8Array {
  // No distance is more than the largest value of a channel, which the border holds and keeps: a cell of the
  // border is never written, so nothing is nearer through it.
  const cube = new Uint8Array(SIDE * SIDE * SIDE).fill(CHANNEL_MAX)
  for (const color of palette) {
    const [red, green, blue] = channelsOf(color)
    cube[FIRST + red * RED_STEP + green * GREEN_STEP + blue] = 0
  }
  sweep(cube, true)
  sweep(cube, false)
  return cube
}

/** The distance of each of some colors from a palette, in the order they are given. */
export function distancesOf(palette: readonly Rgb[], colors: readonly Rgb[]): number[] {
  const distances = distancesFrom(palette)
  return colors.map((color) => {
    const [red, green, blue] = channelsOf(color)
    return distances[FIRST + red * RED_STEP + green * GREEN_STEP + blue]!
  })
}

/** How far the pixels that show are from a palette, where one within `tolerance` of a color of it is on it. */
export function measurePalette(pixels: Rgba, palette: readonly Rgb[], tolerance: number): PaletteMeasure {
  const { width, height, data } = pixels
  const distances = distancesFrom(palette)
  let opaque = 0
  let partial = 0
  let furthest = -1
  let furthestAt = 0
  // A picture holds tens of millions of pixels, so nothing is called and nothing is made for one of them.
  let at = 0
  for (let pixel = 0, count = width * height; pixel < count; pixel++, at += RGBA_BYTES) {
    const alpha = data[at + ALPHA]!
    if (alpha === 0) continue
    const distance = distances[FIRST + data[at]! * RED_STEP + data[at + GREEN]! * GREEN_STEP + data[at + BLUE]!]!
    if (distance > tolerance) {
      if (alpha === OPAQUE) opaque++
      else partial++
    }
    // Only a pixel further off than every one before it is kept, so of several as far off it is the first.
    if (distance > furthest) {
      furthest = distance
      furthestAt = pixel
    }
  }
  if (furthest < 0) return { opaque, partial }
  const from = furthestAt * RGBA_BYTES
  const rgb = rgbOf(data[from]!, data[from + GREEN]!, data[from + BLUE]!)
  return {
    opaque,
    partial,
    largest: { distance: furthest, x: furthestAt % width, y: Math.floor(furthestAt / width), rgb },
  }
}
