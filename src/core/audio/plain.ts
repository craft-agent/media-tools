import { ToolError } from "../errors"

/**
 * The measures taken of a sound's samples themselves, as they go by in pieces: whole frames, the channels of a
 * frame one after another, as finite numbers where full scale is 1. What they give does not depend, to the last
 * bit, on where the samples were cut into pieces.
 *
 * Each channel's sum and sum of squares is taken by plain additions in the samples' order, so each is right to
 * the rounding of its additions. Over the most samples a read holds, that leaves a mean of samples within full
 * scale within a quarter of a millionth of the true one, and their RMS level within a millionth of a decibel.
 * For samples of very different sizes after one another, which a file of 64-bit floating point can hold, a sum
 * can lose the smaller ones.
 */

/** When a sample is at full scale: at or under `least`, or at or over `most`. */
export type FullScale = { least: number; most: number }

/** The samples at full scale of a stream that stores whole numbers of `bits`: the two ends of what they hold. */
export function fullScaleOfWhole(bits: number): FullScale {
  // Two to the power of `bits - 1`, by doubling.
  let half = 1
  for (let bit = 1; bit < bits; bit++) half = half * 2
  return { least: -1, most: (half - 1) / half }
}

/** The samples at full scale of a stream of floating point: those whose magnitude is at least 1. */
export const FULL_SCALE_OF_FLOATING: FullScale = { least: -1, most: 1 }

/** A run of samples at full scale in one channel: where it starts, in frames from the first measured, and how many samples it holds. */
export type FullScaleRun = { channel: number; start: number; length: number }

/** A stretch of silence: where it starts, in frames from the first measured, and how many frames it holds. */
export type SilentStretch = { start: number; length: number }

/** What is measured of each channel. */
export type ChannelSums = {
  /** The largest magnitude among its samples. */
  peak: number
  /** The sum of its samples, and of their squares, each added in the order the samples come. */
  sum: number
  squares: number
  /** Its first and its last sample; none of a sound of no frames. */
  first?: number
  last?: number
}

/** What the samples themselves give, once all of them went by. */
export type PlainMeasure = {
  frames: number
  channels: ChannelSums[]
  fullScale: { samples: number; runs: number; list: FullScaleRun[] }
  silence: {
    /** The frames of silence the sound starts with, and those it ends with: all of them, twice, where every frame is silent. */
    head: number
    tail: number
    /** The silent stretches between the two, of at least the least length; none where no least length was given. */
    inside?: { count: number; list: SilentStretch[] }
  }
}

/** How the samples themselves are measured. */
export type PlainHow = {
  channels: number
  fullScale: FullScale
  /** A sample is silent when its magnitude is under this; where none is given, when it is exactly 0. */
  silentUnder?: number
  /** The least frames of a silent stretch inside the sound that is counted; none counts no stretch. */
  leastSilentFrames?: number
  /** The most runs and the most stretches that are kept for a list; the counts stay whole. */
  keep: number
}

/** Measures the samples themselves: `take` is handed each piece in turn, and `done` gives the measure after the last. */
export function measurePlain(how: PlainHow): { take(piece: Float64Array): void; done(): PlainMeasure } {
  const { channels, silentUnder, leastSilentFrames, keep } = how
  const { least, most } = how.fullScale
  if (!Number.isInteger(channels) || channels < 1) {
    throw new ToolError("internal_error", "The channels of a sound are a whole number of at least 1.")
  }
  if (!Number.isInteger(keep) || keep < 0) {
    throw new ToolError("internal_error", "The runs and stretches kept are a whole number of at least 0.")
  }

  const peaks = new Float64Array(channels)
  const sums = new Float64Array(channels)
  const squares = new Float64Array(channels)
  const firsts = new Float64Array(channels)
  const lasts = new Float64Array(channels)
  let frames = 0

  // Of each channel: whether a run at full scale goes on, and its entry in the list where it has one.
  const running = new Uint8Array(channels)
  const listed = new Array<FullScaleRun | undefined>(channels).fill(undefined)
  const runList: FullScaleRun[] = []
  let fullSamples = 0
  let runs = 0

  // `quiet` counts the silent frames in a row up to here; `heard` says whether any frame before was not silent.
  let quiet = 0
  let heard = false
  let head = 0
  const stretchList: SilentStretch[] = []
  let stretches = 0

  function take(piece: Float64Array): void {
    if (piece.length > 0) {
      const lastFrame = piece.length - channels
      for (let channel = 0; channel < channels; channel++) {
        if (frames === 0) firsts[channel] = piece[channel]!
        lasts[channel] = piece[lastFrame + channel]!
      }
    }

    // Frame by frame, and channel by channel within one: runs then enter their list in the order they start.
    for (let at = 0; at < piece.length; at += channels) {
      let silent = true
      for (let channel = 0; channel < channels; channel++) {
        const x = piece[at + channel]!
        const magnitude = x < 0 ? -x : x

        if (magnitude > peaks[channel]!) peaks[channel] = magnitude
        sums[channel] = sums[channel]! + x
        squares[channel] = squares[channel]! + x * x
        if (x <= least || x >= most) {
          fullSamples++
          if (running[channel] === 0) {
            running[channel] = 1
            runs++
            if (runList.length < keep) {
              const run = { channel, start: frames, length: 0 }
              runList.push(run)
              listed[channel] = run
            } else listed[channel] = undefined
          }
          const run = listed[channel]
          if (run !== undefined) run.length++
        } else running[channel] = 0

        if (!(silentUnder === undefined ? x === 0 : magnitude < silentUnder)) silent = false
      }

      if (silent) quiet++
      else {
        // The silence the sound starts with is its head; one that ends later, short of the end, is inside.
        if (!heard) {
          head = quiet
          heard = true
        } else if (leastSilentFrames !== undefined && quiet > 0 && quiet >= leastSilentFrames) {
          stretches++
          if (stretchList.length < keep) stretchList.push({ start: frames - quiet, length: quiet })
        }
        quiet = 0
      }
      frames++
    }
  }

  function done(): PlainMeasure {
    const channelSums: ChannelSums[] = []
    for (let channel = 0; channel < channels; channel++) {
      const measured: ChannelSums = { peak: peaks[channel]!, sum: sums[channel]!, squares: squares[channel]! }
      if (frames > 0) {
        measured.first = firsts[channel]!
        measured.last = lasts[channel]!
      }
      channelSums.push(measured)
    }
    const silence: PlainMeasure["silence"] = { head: heard ? head : frames, tail: quiet }
    if (leastSilentFrames !== undefined) silence.inside = { count: stretches, list: stretchList }
    return { frames, channels: channelSums, fullScale: { samples: fullSamples, runs, list: runList }, silence }
  }

  return { take, done }
}
