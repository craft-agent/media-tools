import { ToolError } from "../errors"
import { kWeightingAt, LEAST_K_WEIGHTED_RATE } from "./kweighting"
import { log10 } from "./level"

/**
 * The integrated loudness of ITU-R BS.1770-5 and the loudness range of EBU Tech 3342, taken as the samples of a
 * sound go by in pieces. What is kept of a sound is one number for each stretch, some ten to twenty a second,
 * never a sample. Every sum that runs over samples goes on across pieces in one variable, so the bits of a result
 * are the same wherever the pieces are cut.
 *
 * A sample is taken to be finite and of a magnitude of at most 3.4028234663852886e38, which the readers of a sound
 * hold it to: with such samples and weights of at most `LARGEST_WEIGHT` no sum here comes near what a number holds.
 */

/** The length of a block of the loudness and of a window of its range, and how far apart two start, in tenths of a second. */
export const BLOCK_TENTHS = 4
export const WINDOW_TENTHS = 30

/** The gates, in LUFS and in LU, and the two percentiles of the range. */
export const ABSOLUTE_GATE = -70
export const RELATIVE_GATE = 10
export const RANGE_RELATIVE_GATE = 20
export const RANGE_PERCENTILES = [10, 95] as const

/** The tenths of a second in a second: a block and a window start every one of them. */
const TENTHS_A_SECOND = 10

/** The smallest number that holds its exponent in its bits: a smaller one is slow to compute with on some processors. */
const SMALLEST_NORMAL = 2.2250738585072014e-308

/** What BS.1770-5 adds to ten times the logarithm of a mean square, in LUFS. */
const LOUDNESS_OFFSET = -0.691

/** The numbers the two filters of one channel carry from one sample to the next. */
const STATES_A_CHANNEL = 4

/** The largest weight of a channel: the weights of BS.1770-5 are 1 and 1.41, and a larger one than this is a caller's mistake. */
const LARGEST_WEIGHT = 2

/** What a gate left: how many were above (or at) the absolute gate, how many were kept, and the relative gate, in LUFS, where any was above the absolute one. */
export type Gated = { above: number; kept: number; gate?: number }

/** How the loudness is measured: the samples a second, and the weight of each channel, 0 for one that is left out. */
export type LoudnessHow = { rate: number; weights: readonly number[] }

/** The loudness of a sound and its range, with how many blocks and windows it holds whole. */
export type LoudnessMeasure = {
  frames: number
  blocks: Gated & { whole: number; integrated?: number }
  windows: Gated & { whole: number; low?: number; high?: number; range?: number }
}

/** The nearest whole number to a fraction of two whole numbers, a tie going up, with no rounding on the way. */
function nearestOf(numerator: number, denominator: number): number {
  const twice = 2 * numerator + denominator
  return (twice - (twice % (2 * denominator))) / (2 * denominator)
}

/** The loudness, in LUFS, of a mean square of K-weighted samples above 0, the channels weighed and added. */
export function loudnessOf(power: number): number {
  return LOUDNESS_OFFSET + 10 * log10(power)
}

/** The mean of the mean squares, added from the first on. */
function meanOf(powers: ArrayLike<number>): number {
  let total = 0
  for (let at = 0; at < powers.length; at++) total += powers[at]!
  return total / powers.length
}

/**
 * The integrated loudness of the mean squares of a sound's blocks, in LUFS; none where no block is kept. BS.1770-5,
 * equations (5) to (7), keeps a block that is above both the absolute gate and the relative one, which lies
 * `RELATIVE_GATE` under the loudness of the blocks above the absolute gate. A block of a mean square of 0 has no
 * loudness and is above nothing.
 */
export function integratedOf(powers: ArrayLike<number>): Gated & { integrated?: number } {
  const above: number[] = []
  for (let at = 0; at < powers.length; at++) {
    const power = powers[at]!
    if (power > 0 && loudnessOf(power) > ABSOLUTE_GATE) above.push(power)
  }
  if (above.length === 0) return { above: 0, kept: 0 }
  const gate = loudnessOf(meanOf(above)) - RELATIVE_GATE
  const kept = above.filter((power) => loudnessOf(power) > gate)
  if (kept.length === 0) return { above: above.length, kept: 0, gate }
  return { above: above.length, kept: kept.length, gate, integrated: loudnessOf(meanOf(kept)) }
}

/**
 * The loudness range of the mean squares of a sound's windows, in LU, with the two levels it lies between, in LUFS;
 * none where no window is kept. The reference code of EBU Tech 3342 keeps a window that is at or above both the
 * absolute gate and the relative one, which lies `RANGE_RELATIVE_GATE` under the loudness of the mean of the windows
 * at or above the absolute gate. The range lies between two entries of the kept levels in order, with no value made
 * up between two.
 */
export function rangeOf(powers: ArrayLike<number>): Gated & { low?: number; high?: number; range?: number } {
  const above: number[] = []
  for (let at = 0; at < powers.length; at++) {
    const power = powers[at]!
    if (power > 0 && loudnessOf(power) >= ABSOLUTE_GATE) above.push(power)
  }
  if (above.length === 0) return { above: 0, kept: 0 }
  const gate = loudnessOf(meanOf(above)) - RANGE_RELATIVE_GATE
  const levels = Float64Array.from(above, loudnessOf)
    .filter((level) => level >= gate)
    .sort()
  if (levels.length === 0) return { above: above.length, kept: 0, gate }
  // The entry the reference code takes for a percentile, counted from 0: round((n - 1) * p / 100), a half going up.
  const entry = (percent: number): number => {
    const scaled = (levels.length - 1) * percent + 50
    return levels[(scaled - (scaled % 100)) / 100]!
  }
  const low = entry(RANGE_PERCENTILES[0])
  const high = entry(RANGE_PERCENTILES[1])
  return { above: above.length, kept: levels.length, gate, low, high, range: high - low }
}

/**
 * Takes the loudness of a sound from its pieces of whole frames; `done` is asked once, after the last piece.
 *
 * A block is `BLOCK_TENTHS` tenths of a second and a window `WINDOW_TENTHS`, and one of each starts every tenth of
 * a second: block `j` starts at the sample nearest to `j` tenths of a second, a tie going to the later, and a block
 * holds the nearest whole number of samples to its length. Each block's own start is rounded, so no error adds up
 * over an hour, at a rate that tenths of a second do not divide too. A block or a window that would not lie whole in
 * the sound is left out; nothing is padded.
 */
export function measureLoudness({ rate, weights }: LoudnessHow): {
  take(piece: Float64Array): void
  done(): LoudnessMeasure
} {
  const filters = Number.isInteger(rate) ? kWeightingAt(rate) : undefined
  const channels = weights.length
  if (filters === undefined || channels === 0 || !weights.every((weight) => weight >= 0 && weight <= LARGEST_WEIGHT)) {
    throw new ToolError(
      "internal_error",
      `A loudness is measured at a whole rate of at least ${LEAST_K_WEIGHTED_RATE}, of at least one channel, ` +
        `each of a weight from 0 to ${LARGEST_WEIGHT}.`,
    )
  }
  const [b0, b1, b2, a1, a2] = filters.shelf
  const [c0, c1, c2, d1, d2] = filters.highPass
  // Of each channel: the numbers its two filters carry from one sample to the next, and the sum of the squares of its
  // weighted samples in the stretch that is open.
  const states = new Float64Array(channels * STATES_A_CHANNEL)
  const running = new Float64Array(channels)
  const blockLength = nearestOf(BLOCK_TENTHS * rate, TENTHS_A_SECOND)
  // A window is a whole number of samples at every rate, so it always ends where a block starts.
  const windowLength = (WINDOW_TENTHS / TENTHS_A_SECOND) * rate
  const startOf = (block: number): number => nearestOf(block * rate, TENTHS_A_SECOND)
  // A stretch runs from one sample at which a block starts or ends to the next such sample. A block ends where another
  // starts only at a rate that a fifth of a second divides, which is why the stretches are cut at the blocks' ends
  // too. `ends` is where each closed stretch ends, and `energies` the weighted sum of squares it holds.
  const ends: number[] = []
  const energies: number[] = []
  let frames = 0
  let nextStart = 1
  let nextEnd = 0
  let boundary = Math.min(startOf(nextStart), startOf(nextEnd) + blockLength)

  const close = (): void => {
    let energy = 0
    for (let channel = 0; channel < channels; channel++) {
      energy += weights[channel]! * running[channel]!
      running[channel] = 0
    }
    // A filter left with a state this small after a sound went silent would keep computing with it to the end of the
    // silence, many times slower on some processors. It is reset here, at a place in the sound and not in a piece, so
    // no result depends on the pieces; no number a sound of whole or floating-point samples gives is changed.
    for (let at = 0; at < states.length; at++) {
      const state = states[at]!
      if (state < SMALLEST_NORMAL && state > -SMALLEST_NORMAL) states[at] = 0
    }
    ends.push(boundary)
    energies.push(energy)
    while (startOf(nextStart) <= frames) nextStart++
    while (startOf(nextEnd) + blockLength <= frames) nextEnd++
    boundary = Math.min(startOf(nextStart), startOf(nextEnd) + blockLength)
  }

  /** The mean square of every stretch of `length` frames that starts where a block does and lies whole in the sound. */
  const powersOf = (length: number): number[] => {
    const powers: number[] = []
    let first = 0
    for (let block = 0; startOf(block) + length <= frames; block++) {
      const from = startOf(block)
      while (first < ends.length && ends[first]! <= from) first++
      let energy = 0
      for (let at = first; at < ends.length && ends[at]! <= from + length; at++) energy += energies[at]!
      powers.push(energy / length)
    }
    return powers
  }

  return {
    take(piece) {
      const count = piece.length / channels
      let at = 0
      while (at < count) {
        const until = Math.min(count, at + (boundary - frames))
        for (let channel = 0; channel < channels; channel++) {
          if (weights[channel] === 0) continue
          const base = channel * STATES_A_CHANNEL
          let s1 = states[base]!
          let s2 = states[base + 1]!
          let s3 = states[base + 2]!
          let s4 = states[base + 3]!
          let total = running[channel]!
          // The two filters in the transposed second direct form, the shelf first.
          for (let index = at * channels + channel, end = until * channels; index < end; index += channels) {
            const x = piece[index]!
            const y = b0 * x + s1
            s1 = b1 * x - a1 * y + s2
            s2 = b2 * x - a2 * y
            const z = c0 * y + s3
            s3 = c1 * y - d1 * z + s4
            s4 = c2 * y - d2 * z
            total += z * z
          }
          states[base] = s1
          states[base + 1] = s2
          states[base + 2] = s3
          states[base + 3] = s4
          running[channel] = total
        }
        frames += until - at
        at = until
        if (frames === boundary) close()
      }
    },
    done() {
      const blocks = powersOf(blockLength)
      const windows = powersOf(windowLength)
      return {
        frames,
        blocks: { whole: blocks.length, ...integratedOf(blocks) },
        windows: { whole: windows.length, ...rangeOf(windows) },
      }
    },
  }
}
