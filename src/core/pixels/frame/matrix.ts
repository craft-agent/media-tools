/**
 * Luma and color as red, green and blue by the matrix of BT.601, in full or in limited range. Each channel is one
 * fraction of whole numbers below 2^53, which the language holds exactly, rounded to the nearest with a half up.
 */

import { BLUE, GREEN, RGBA_BYTES } from "../rgba"
import type { FrameRange } from "./layouts"

/** The thousandths of red, of green and of blue in luma, and the whole they make. */
const RED_SHARE = 299
const GREEN_SHARE = 587
const BLUE_SHARE = 114
const WHOLE = RED_SHARE + GREEN_SHARE + BLUE_SHARE

/** The values a sample of a byte can have, the largest of them, and the one that stands for no color. */
const SAMPLE_VALUES = 256
const LARGEST = SAMPLE_VALUES - 1
const NO_COLOR = 128

/** The luma of black in limited range, and the levels its luma and its color span. */
const LIMITED_BLACK = 16
const LIMITED_LUMA_SPAN = 235 - LIMITED_BLACK
const LIMITED_COLOR_SPAN = 240 - 16

/**
 * What brings the samples of a range over one denominator: the luma of black, the factor of the denominator, and
 * the factors of luma and of color.
 */
type Scale = { black: number; common: number; luma: number; color: number }

/** The scale of each range: full range takes its samples as they are. */
const SCALES: Readonly<Record<FrameRange, Scale>> = {
  full: { black: 0, common: 1, luma: 1, color: 1 },
  limited: {
    black: LIMITED_BLACK,
    common: LIMITED_LUMA_SPAN * LIMITED_COLOR_SPAN,
    luma: LARGEST * LIMITED_COLOR_SPAN,
    color: LARGEST * LIMITED_LUMA_SPAN,
  },
}

/** What turns the luma and the color of a pixel into its red, green and blue in one range. */
export type Matrix = {
  /** By luma: twice its numerator, and the denominator once more, which rounds a half up. */
  luma: Float64Array
  /** By Cr: twice what is added to the numerator of red. */
  toRed: Float64Array
  /** By Cb: twice what Cb takes from the numerator of green. */
  fromBlue: Float64Array
  /** By Cr: twice what Cr takes from the numerator of green. */
  fromRed: Float64Array
  /** By Cb: twice what is added to the numerator of blue. */
  toBlue: Float64Array
  /** Twice the denominator of the three channels. */
  divisor: number
}

/** The matrix of a range, with each term of the three numerators for every value of its sample. */
export function matrixOf(range: FrameRange): Matrix {
  const scale = SCALES[range]
  const denominator = GREEN_SHARE * WHOLE * scale.common
  const matrix: Matrix = {
    luma: new Float64Array(SAMPLE_VALUES),
    toRed: new Float64Array(SAMPLE_VALUES),
    fromBlue: new Float64Array(SAMPLE_VALUES),
    fromRed: new Float64Array(SAMPLE_VALUES),
    toBlue: new Float64Array(SAMPLE_VALUES),
    divisor: 2 * denominator,
  }
  for (let sample = 0; sample < SAMPLE_VALUES; sample++) {
    const color = scale.color * (sample - NO_COLOR)
    const ofRed = 2 * (WHOLE - RED_SHARE) * color
    const ofBlue = 2 * (WHOLE - BLUE_SHARE) * color
    matrix.luma[sample] = 2 * (scale.luma * GREEN_SHARE * WHOLE * (sample - scale.black)) + denominator
    matrix.toRed[sample] = 2 * (ofRed * GREEN_SHARE)
    matrix.fromBlue[sample] = 2 * (BLUE_SHARE * ofBlue)
    matrix.fromRed[sample] = 2 * (RED_SHARE * ofRed)
    matrix.toBlue[sample] = 2 * (ofBlue * GREEN_SHARE)
  }
  return matrix
}

/**
 * Writes the red, the green and the blue of `width` pixels into `out` from `to` on, four bytes a pixel, and
 * leaves the fourth byte of each as it is. `luma` is read from `from` on; `blue` and `red` hold the color of
 * each pixel of the row from 0 on (Cb and Cr).
 */
export function rgbRow(
  matrix: Matrix,
  luma: Uint8Array,
  from: number,
  blue: Uint8Array,
  red: Uint8Array,
  width: number,
  out: Uint8Array,
  to: number,
): void {
  const { luma: ofLuma, toRed, fromBlue, fromRed, toBlue, divisor } = matrix
  for (let x = 0, at = to; x < width; x++, at += RGBA_BYTES) {
    const base = ofLuma[luma[from + x]]
    const cb = blue[x]
    const cr = red[x]
    const r = Math.floor((base + toRed[cr]) / divisor)
    const g = Math.floor((base - fromBlue[cb] - fromRed[cr]) / divisor)
    const b = Math.floor((base + toBlue[cb]) / divisor)
    out[at] = r < 0 ? 0 : r > LARGEST ? LARGEST : r
    out[at + GREEN] = g < 0 ? 0 : g > LARGEST ? LARGEST : g
    out[at + BLUE] = b < 0 ? 0 : b > LARGEST ? LARGEST : b
  }
}
