import type { Size } from "../../file/picture/types"
import { ALPHA, BLUE, GREEN, RGBA_BYTES, type Rgba } from "../../pixels/rgba"
import type { Box } from "../box"
import { CHANNEL_MAX } from "../hex"
import { nearestOf, weightsOf, type AxisWeights, type ScaleRule } from "./weights"
import { roundedOf } from "./whole"

/** The window of a picture scaled to a size by the nearest pixel, each of its pixels copied as stored. */
function copied({ width, height, data }: Rgba, size: Size, window: Box): Rgba {
  /** Where in a row of the picture the pixel of each column made starts. */
  const columns = new Int32Array(window.width)
  for (let x = 0; x < window.width; x++) columns[x] = nearestOf(width, size.width, window.x + x) * RGBA_BYTES
  const made = new Uint8Array(window.width * window.height * RGBA_BYTES)
  let to = 0
  for (let y = 0; y < window.height; y++) {
    const row = nearestOf(height, size.height, window.y + y) * width * RGBA_BYTES
    for (let x = 0; x < window.width; x++, to += RGBA_BYTES) {
      const from = row + columns[x]
      made[to] = data[from]
      made[to + GREEN] = data[from + GREEN]
      made[to + BLUE] = data[from + BLUE]
      made[to + ALPHA] = data[from + ALPHA]
    }
  }
  return { width: window.width, height: window.height, data: made }
}

/**
 * Adds a row of the picture, by its weight, to the sums of the columns: of each pixel's alpha, and of its red, its
 * green and its blue each times that alpha. The row's pixels start at `from`, one for each four sums.
 */
function gather(sums: Float64Array, data: Uint8Array, from: number, weight: number): void {
  for (let sum = 0; sum < sums.length; sum += RGBA_BYTES) {
    const at = from + sum
    const alpha = data[at + ALPHA]
    if (alpha === 0) continue
    const weighed = weight * alpha
    sums[sum] += weighed * data[at]
    sums[sum + GREEN] += weighed * data[at + GREEN]
    sums[sum + BLUE] += weighed * data[at + BLUE]
    sums[sum + ALPHA] += weighed
  }
}

/**
 * A weighted sum over what its weights add up to, as a channel holds it: rounded once to the nearest, a half away
 * from zero, and held within 0 and 255. Both are whole numbers far under 2^53, so the rounding is exact.
 */
function channelOf(sum: number, weight: number): number {
  return sum <= 0 ? 0 : Math.min(CHANNEL_MAX, roundedOf(sum, weight))
}

/**
 * Makes a row of the result from the sums of the columns, the first of which is the column `least` of the picture.
 * The row starts at `to` in `made`, whose bytes are 0: a pixel worked out as fully transparent stays so.
 */
function lay(made: Uint8Array, to: number, sums: Float64Array, across: AxisWeights, least: number, one: number): void {
  const { first, count, weights, taps } = across
  for (let x = 0; x < first.length; x++, to += RGBA_BYTES) {
    let red = 0
    let green = 0
    let blue = 0
    let alpha = 0
    let sum = (first[x] - least) * RGBA_BYTES
    for (let tap = 0; tap < count[x]; tap++, sum += RGBA_BYTES) {
      const weight = weights[x * taps + tap]
      red += weight * sums[sum]
      green += weight * sums[sum + GREEN]
      blue += weight * sums[sum + BLUE]
      alpha += weight * sums[sum + ALPHA]
    }
    const stored = channelOf(alpha, one)
    if (stored === 0) continue
    made[to] = channelOf(red, alpha)
    made[to + GREEN] = channelOf(green, alpha)
    made[to + BLUE] = channelOf(blue, alpha)
    made[to + ALPHA] = stored
  }
}

/** The pixels the weights of two axes give of a picture, a row of the result at a time. */
function weighed({ width, data }: Rgba, across: AxisWeights, down: AxisWeights): Rgba {
  /** The columns of the picture that any pixel made takes from: from `least` up to `end`. */
  let least = width
  let end = 0
  for (let x = 0; x < across.first.length; x++) {
    least = Math.min(least, across.first[x])
    end = Math.max(end, across.first[x] + across.count[x])
  }
  const sums = new Float64Array((end - least) * RGBA_BYTES)
  const rowLength = across.first.length * RGBA_BYTES
  const made = new Uint8Array(rowLength * down.first.length)
  const one = across.one * down.one
  for (let y = 0; y < down.first.length; y++) {
    sums.fill(0)
    for (let tap = 0; tap < down.count[y]; tap++) {
      const weight = down.weights[y * down.taps + tap]
      if (weight !== 0) gather(sums, data, ((down.first[y] + tap) * width + least) * RGBA_BYTES, weight)
    }
    lay(made, y * rowLength, sums, across, least, one)
  }
  return { width: across.first.length, height: down.first.length, data: made }
}

/**
 * A picture scaled to a size by a rule. `window` is the box of the scaled picture that is made, the whole of it
 * where none is given: what lies outside it is never worked out.
 */
export function scaled(
  pixels: Rgba,
  size: Size,
  rule: ScaleRule,
  window: Box = { x: 0, y: 0, width: size.width, height: size.height },
): Rgba {
  const kept = size.width === pixels.width && size.height === pixels.height
  if (rule === "nearest" || kept) return copied(pixels, size, window)
  return weighed(
    pixels,
    weightsOf(rule, pixels.width, size.width, window.x, window.width),
    weightsOf(rule, pixels.height, size.height, window.y, window.height),
  )
}
