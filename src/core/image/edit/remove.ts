import { ALPHA, BLUE, GREEN, RGBA_BYTES, type Rgba } from "../../pixels/rgba"
import { unmet, type Box } from "../box"
import { channelsOf, type Rgb } from "../hex"

/** The two ways a flat background is removed, as a call names them. */
export const REMOVALS = ["flood", "key"] as const

/** One of the two ways. */
export type RemovalWay = (typeof REMOVALS)[number]

/** A removal: the color that goes, the most a channel may differ from it, and the way. */
export type Removal = { color: Rgb; tolerance: number; by: RemovalWay }

/**
 * What a removal counted: the pixels that match, those of them a flood reaches from the picture's edge, and those
 * it does not, with the box around these where there are any.
 */
export type RemovalCounts = {
  matched: number
  reached: number
  unreached: number
  unreached_box?: Box
}

// The state of a pixel is one byte of these.
/** The flood may go through the pixel, and has not reached it. */
const OPEN = 1
/** The pixel matches the color. */
const MATCHES = 2
/** The flood has reached the pixel. */
const REACHED = 4

/** The seeds the stack of a flood holds before it first grows. */
const FIRST_SEEDS = 1024

/** The state of each pixel before the flood: open where it matches or is fully transparent. */
function statesOf({ width, height, data }: Rgba, color: Rgb, tolerance: number): Uint8Array {
  const [red, green, blue] = channelsOf(color)
  const states = new Uint8Array(width * height)
  for (let pixel = 0, at = 0; pixel < states.length; pixel++, at += RGBA_BYTES) {
    if (data[at + ALPHA] === 0) states[pixel] = OPEN
    else if (
      Math.abs(data[at]! - red) <= tolerance &&
      Math.abs(data[at + GREEN]! - green) <= tolerance &&
      Math.abs(data[at + BLUE]! - blue) <= tolerance
    ) {
      states[pixel] = OPEN | MATCHES
    }
  }
  return states
}

/**
 * Marks as reached every open pixel a flood comes to from the picture's edge, going to the four beside a pixel. It
 * fills a run of a row at a time, from a stack of its own that holds one seed for each run of open pixels met in the
 * rows above and below.
 */
function flood(states: Uint8Array, width: number, height: number): void {
  let seeds = new Int32Array(FIRST_SEEDS)
  let count = 0
  const seed = (pixel: number) => {
    if (count === seeds.length) {
      const grown = new Int32Array(seeds.length * 2)
      grown.set(seeds)
      seeds = grown
    }
    seeds[count++] = pixel
  }
  const seedRuns = (first: number, last: number) => {
    let inRun = false
    for (let pixel = first; pixel <= last; pixel++) {
      const open = (states[pixel]! & OPEN) !== 0
      if (open && !inRun) seed(pixel)
      inRun = open
    }
  }
  const onEdge = (pixel: number) => {
    if (states[pixel]! & OPEN) seed(pixel)
  }
  for (let x = 0; x < width; x++) {
    onEdge(x)
    onEdge((height - 1) * width + x)
  }
  for (let y = 1; y < height - 1; y++) {
    onEdge(y * width)
    onEdge(y * width + width - 1)
  }
  while (count > 0) {
    const from = seeds[--count]!
    if (!(states[from]! & OPEN)) continue
    const start = from - (from % width)
    const end = start + width - 1
    let first = from
    while (first > start && states[first - 1]! & OPEN) first--
    let last = from
    while (last < end && states[last + 1]! & OPEN) last++
    for (let pixel = first; pixel <= last; pixel++) states[pixel]! ^= OPEN | REACHED
    if (start > 0) seedRuns(first - width, last - width)
    if (end < states.length - 1) seedRuns(first + width, last + width)
  }
}

/** A picture with a flat background removed, and what the removal counted. */
export function removed(pixels: Rgba, removal: Removal): { pixels: Rgba; counts: RemovalCounts } {
  const { width, height, data } = pixels
  const { color, tolerance, by } = removal
  const states = statesOf(pixels, color, tolerance)
  flood(states, width, height)
  const made = new Uint8Array(data)
  const met = unmet(width, height)
  let reached = 0
  let unreached = 0
  let pixel = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++, pixel++) {
      const state = states[pixel]!
      if (!(state & MATCHES)) continue
      if (state & REACHED) reached++
      else {
        unreached++
        if (x < met.left) met.left = x
        if (x > met.right) met.right = x
        // The rows are met from the top, so the first is the top one and the latest the bottom one.
        if (y < met.top) met.top = y
        met.bottom = y
        if (by === "flood") continue
      }
      const at = pixel * RGBA_BYTES
      made[at] = 0
      made[at + GREEN] = 0
      made[at + BLUE] = 0
      made[at + ALPHA] = 0
    }
  }
  const box = { x: met.left, y: met.top, width: met.right - met.left + 1, height: met.bottom - met.top + 1 }
  return {
    pixels: { width, height, data: made },
    counts: {
      matched: reached + unreached,
      reached,
      unreached,
      ...(unreached === 0 ? {} : { unreached_box: box }),
    },
  }
}
