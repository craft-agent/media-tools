import { PI, sineOfHalfTurns } from "../sine"
import { roomFor } from "./sound"

/** The name a result gives the resampler. */
export const RESAMPLER = "kaiser_sinc_64"

/** The input samples the kernel reaches to each side of an instant, where it is not stretched. */
export const KERNEL_HALF = 64

/** Where the kernel cuts, as a part of half the lower of the two rates. */
export const KERNEL_CUTOFF = 0.945

/** The β of the Kaiser window. */
export const KAISER_BETA = 10.5

/** The phases from one input sample to the next, where the kernel is not stretched. */
export const PHASES = 1024

/** The largest step from one new sample to the next, in input samples. */
export const MAX_STEP = 256

/** The terms of the series of the Bessel function. */
const BESSEL_TERMS = 30

/** The modified Bessel function of the first kind and order 0: its series, nested from the smallest term on. */
export function bessel(z: number): number {
  const half = z / 2
  const square = half * half
  let rest = 0
  for (let k = BESSEL_TERMS; k >= 1; k--) rest = (rest + 1) * (square / (k * k))
  return 1 + rest
}

/** The Bessel function at β, which the window is divided by, so that it is 1 at the middle of the kernel. */
const WINDOW_DIVISOR = bessel(KAISER_BETA)

/** The kernel, not stretched, at a distance of so many input samples, of 0 or more: a sinc under a Kaiser window. */
export function kernelAt(u: number): number {
  if (u >= KERNEL_HALF) return 0
  const a = u / KERNEL_HALF
  const window = bessel(KAISER_BETA * Math.sqrt(1 - a * a)) / WINDOW_DIVISOR
  const v = KERNEL_CUTOFF * u
  const sinc = v === 0 ? 1 : sineOfHalfTurns(v) / (PI * v)
  return KERNEL_CUTOFF * sinc * window
}

/** The rows of the kernel for one stretch: `phases + 1` rows of `2 * taps` coefficients, one after another. */
export type Rows = { taps: number; phases: number; rows: Float64Array }

/** The rows that were last asked for, and their stretch. */
let kept: { stretch: number; made: Rows } | undefined

/**
 * The rows of the kernel for a stretch of 1 or more: the step where the new samples stand farther apart than the
 * old, else 1. The rows of the stretch last asked for are kept, so asking for it again makes nothing.
 */
export function rowsOf(stretch: number): Rows {
  if (kept?.stretch === stretch) return kept.made
  const taps = Math.ceil(KERNEL_HALF * stretch)
  const phases = Math.max(1, Math.ceil(PHASES / stretch))
  const width = 2 * taps
  const rows = roomFor((phases + 1) * width)
  for (let p = 0; p <= phases; p++) {
    const phase = p / phases
    for (let j = 0; j < width; j++) {
      // The input sample's place from the whole place of the new sample.
      const k = j - taps + 1
      rows[p * width + j] = kernelAt(Math.abs((k - phase) / stretch)) / stretch
    }
  }
  kept = { stretch, made: { taps, phases, rows } }
  return kept.made
}
