import { ToolError } from "../errors"

/**
 * The true peak of a sound by the interpolating filter of ITU-R BS.1770-5, Annex 2, taken as its samples go by in
 * pieces. The true peak is an estimate, and the Recommendation gives this filter as one that satisfies it. No phase
 * of the filter hands a sample on as it is, so alone it reads under a sample that is itself a peak: the true peak is
 * the larger of the largest sample and the largest value the filter gives. What lies before the first sample and
 * after the last is taken as 0, so a sound that starts at once reads the swing its start makes.
 *
 * A sample is taken to be finite and of a magnitude of at most 3.4028234663852886e38, which the readers of a sound
 * hold it to: for such samples the sums of the filter are far from what a number holds.
 */

/** By how much the filter oversamples, and how many coefficients it has. */
export const OVERSAMPLING = 4
export const FILTER_TAPS = 48

/** The coefficients of each phase of the filter. */
const TAPS = FILTER_TAPS / OVERSAMPLING

/** The samples before one that a value between two is made from. */
const BEFORE = TAPS - 1

/** The coefficients are each a whole number over this, so the sums are taken in whole coefficients and divided once. */
const UNIT = 8192

/** The most frames of a piece that are worked through at once, so what is kept to work on does not grow with a piece. */
const SLAB_FRAMES = 4096

/** Phase 0 of the Recommendation's filter, in units of 1/8192, the newest sample's first. Phase 3 is it backwards. */
export const PHASE_0: readonly number[] = [14, 90, -161, 272, -487, 1125, 7964, -838, 390, -218, 122, -68]

/** Phase 1 of the Recommendation's filter, in units of 1/8192, the newest sample's first. Phase 2 is it backwards. */
export const PHASE_1: readonly number[] = [-239, 240, -424, 730, -1364, 3810, 6388, -1641, 832, -477, 271, -155]

/** The peaks of one channel: the largest magnitude among its samples, the largest the filter gives between them, and the larger of the two, which is its true peak. */
export type TruePeak = { sample: number; between: number; peak: number }

/**
 * The largest magnitude, in units of 1/8192, that the four phases give at `count` samples, which stand in `line`
 * after the 11 that came before them. `most` is the largest so far.
 */
function between(line: Float64Array, count: number, most: number): number {
  let x1 = line[BEFORE - 1]!,
    x2 = line[BEFORE - 2]!,
    x3 = line[BEFORE - 3]!,
    x4 = line[BEFORE - 4]!,
    x5 = line[BEFORE - 5]!
  let x6 = line[BEFORE - 6]!,
    x7 = line[BEFORE - 7]!,
    x8 = line[BEFORE - 8]!,
    x9 = line[BEFORE - 9]!,
    x10 = line[BEFORE - 10]!,
    x11 = line[0]!
  for (let at = BEFORE, end = BEFORE + count; at < end; at++) {
    const x0 = line[at]!
    // `a` to `d` are the four phases written out, each added from the newest sample on: the coefficients of `a` are
    // those of `PHASE_0` in order, those of `b` of `PHASE_1`, and `c` and `d` take the same two backwards.
    let a =
      14 * x0 +
      90 * x1 -
      161 * x2 +
      272 * x3 -
      487 * x4 +
      1125 * x5 +
      7964 * x6 -
      838 * x7 +
      390 * x8 -
      218 * x9 +
      122 * x10 -
      68 * x11
    let b =
      -239 * x0 +
      240 * x1 -
      424 * x2 +
      730 * x3 -
      1364 * x4 +
      3810 * x5 +
      6388 * x6 -
      1641 * x7 +
      832 * x8 -
      477 * x9 +
      271 * x10 -
      155 * x11
    let c =
      -155 * x0 +
      271 * x1 -
      477 * x2 +
      832 * x3 -
      1641 * x4 +
      6388 * x5 +
      3810 * x6 -
      1364 * x7 +
      730 * x8 -
      424 * x9 +
      240 * x10 -
      239 * x11
    let d =
      -68 * x0 +
      122 * x1 -
      218 * x2 +
      390 * x3 -
      838 * x4 +
      7964 * x5 +
      1125 * x6 -
      487 * x7 +
      272 * x8 -
      161 * x9 +
      90 * x10 +
      14 * x11
    if (a < 0) a = -a
    if (b < 0) b = -b
    if (c < 0) c = -c
    if (d < 0) d = -d
    if (a > most) most = a
    if (b > most) most = b
    if (c > most) most = c
    if (d > most) most = d
    x11 = x10
    x10 = x9
    x9 = x8
    x8 = x7
    x7 = x6
    x6 = x5
    x5 = x4
    x4 = x3
    x3 = x2
    x2 = x1
    x1 = x0
  }
  return most
}

/** Takes the peaks of each channel of a sound from its pieces of whole frames. */
export function measureTruePeak(channels: number): {
  take(piece: Float64Array): void
  done(): TruePeak[]
} {
  if (!Number.isInteger(channels) || channels < 1) {
    throw new ToolError("internal_error", "A true peak is measured of a whole number of channels, at least 1.")
  }
  // The last 11 samples of each channel, 0 before the sound.
  const history = new Float64Array(channels * BEFORE)
  // In units of 1/8192.
  const interpolated = new Float64Array(channels)
  const sampled = new Float64Array(channels)
  // One channel's samples of a slab, after those before them.
  const line = new Float64Array(BEFORE + SLAB_FRAMES)

  return {
    take(piece) {
      const count = piece.length / channels
      for (let channel = 0; channel < channels; channel++) {
        const kept = channel * BEFORE
        let peak = sampled[channel]!
        let most = interpolated[channel]!
        for (let start = 0; start < count; start += SLAB_FRAMES) {
          const slab = Math.min(SLAB_FRAMES, count - start)
          for (let tap = 0; tap < BEFORE; tap++) line[tap] = history[kept + tap]!
          for (let frame = 0, index = start * channels + channel; frame < slab; frame++, index += channels) {
            const x = piece[index]!
            line[BEFORE + frame] = x
            const magnitude = x < 0 ? -x : x
            if (magnitude > peak) peak = magnitude
          }
          most = between(line, slab, most)
          for (let tap = 0; tap < BEFORE; tap++) history[kept + tap] = line[slab + tap]!
        }
        sampled[channel] = peak
        interpolated[channel] = most
      }
    },
    done() {
      // What follows the last sample is 0: eleven more values are made, so that every value between the last samples
      // is among those looked at.
      const peaks: TruePeak[] = []
      for (let channel = 0; channel < channels; channel++) {
        const kept = channel * BEFORE
        for (let tap = 0; tap < BEFORE; tap++) {
          line[tap] = history[kept + tap]!
          line[BEFORE + tap] = 0
        }
        const most = between(line, BEFORE, interpolated[channel]!) / UNIT
        const sample = sampled[channel]!
        peaks.push({ sample, between: most, peak: most > sample ? most : sample })
      }
      return peaks
    },
  }
}
