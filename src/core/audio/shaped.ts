import { fraction, seconds } from "../file/time"
import type { SampleStore } from "../samples/sound"
import { LEAST_K_WEIGHTED_RATE, PRINTED_RATE } from "./kweighting"
import { levelOf, levelOfPower, rounded } from "./level"
import { ABSOLUTE_GATE, type Gated, type LoudnessMeasure } from "./loudness"
import { LOUDNESS_METHOD, RANGE_METHOD } from "./measured"
import type { PlainMeasure } from "./plain"
import {
  LEVEL_DIGITS,
  MEAN_DIGITS,
  type AudioChannel,
  type AudioFullScale,
  type AudioLoudness,
  type AudioLoudnessRange,
  type AudioNotRun,
  type AudioPeak,
  type AudioRms,
  type AudioSilence,
  type AudioTruePeak,
} from "./schemas"
import type { TruePeak } from "./truepeak"

/** The numbers of a result, each part of it from what the meters give. */

/** Why the level of a peak is not given. */
const NO_PEAK_LEVEL = "A magnitude of 0 has no level."

/** Why the level of a mean square is not given. */
const NO_RMS_LEVEL = "A mean square of 0 has no level."

/** Why the level of a mean square is not given where the samples are not 0 and their squares are. */
const NO_SQUARES = "The samples are so small that their squares are 0 as numbers, so their mean square has no level."

/** A magnitude as a level, rounded up: a peak is held against a ceiling. */
function peakLevelOf(magnitude: number): AudioTruePeak {
  if (magnitude === 0) return { absent: { level: NO_PEAK_LEVEL } }
  return { level: rounded(levelOf(magnitude), LEVEL_DIGITS, "up") }
}

/** A sample peak. */
export function peakOf(magnitude: number): AudioPeak {
  return { magnitude, ...peakLevelOf(magnitude) }
}

/** A true peak. */
export function truePeakOf({ peak }: Pick<TruePeak, "peak">): AudioTruePeak {
  return peakLevelOf(peak)
}

/** The RMS level of the mean of the squares of some samples, which are all 0 where `silent`. */
export function rmsOfMean(meanSquare: number, silent: boolean): AudioRms {
  if (meanSquare === 0) return { absent: { level: silent ? NO_RMS_LEVEL : NO_SQUARES } }
  return { level: rounded(levelOfPower(meanSquare), LEVEL_DIGITS) }
}

/**
 * The RMS level of the sum of the squares of `count` samples whose largest magnitude is `peak`. The square of a
 * sample under some 1.5e-162, which only 64-bit floating point holds, is 0 as a number: such samples have a peak
 * and no mean square that a level could be taken of.
 */
export function rmsOf(squares: number, count: number, peak: number): AudioRms {
  return rmsOfMean(squares / count, peak === 0)
}

/** The seconds a count of samples lasts at a rate, to the microsecond. */
export function secondsOf(samples: number, rate: number): number {
  return seconds(fraction(samples, rate)!)
}

/** The peak, the true peak and the RMS level over all channels. */
export function overallOf(
  { frames, channels }: PlainMeasure,
  truePeaks: readonly TruePeak[],
): { peak: AudioPeak; true_peak: AudioTruePeak; rms: AudioRms } {
  let squares = 0
  for (const channel of channels) squares += channel.squares
  const peak = Math.max(...channels.map((channel) => channel.peak))
  return {
    peak: peakOf(peak),
    true_peak: truePeakOf({ peak: Math.max(...truePeaks.map((each) => each.peak)) }),
    rms: rmsOf(squares, frames * channels.length, peak),
  }
}

/** The same of each channel alone, with the mean of its samples and its first and last one. */
export function channelsOf({ frames, channels }: PlainMeasure, truePeaks: readonly TruePeak[]): AudioChannel[] {
  return channels.map((channel, index) => ({
    peak: peakOf(channel.peak),
    true_peak: truePeakOf(truePeaks[index]!),
    rms: rmsOf(channel.squares, frames, channel.peak),
    dc: rounded(channel.sum / frames, MEAN_DIGITS),
    first: channel.first!,
    last: channel.last!,
  }))
}

/** The samples at full scale of a sound whose first measured sample is at `start`. */
export function fullScaleOf(
  { fullScale }: PlainMeasure,
  store: SampleStore | undefined,
  start: number,
): AudioFullScale {
  return {
    ...(store?.numbers === "whole" ? { rule: "whole" as const, bits: store.bits } : { rule: "magnitude" as const }),
    samples: fullScale.samples,
    runs: fullScale.runs,
    list: fullScale.list.map((run) => ({ ...run, start: run.start + start })),
  }
}

/** How the silence of a sound is told: at its rate, from its first measured sample, by what the call gave. */
type SilenceHow = { rate: number; start: number; under?: number; leastSilentFrames?: number }

/** The silence of a sound. */
export function silenceOf({ silence }: PlainMeasure, how: SilenceHow): AudioSilence {
  const { rate, start, under, leastSilentFrames } = how
  const lengthOf = (samples: number) => ({ samples, seconds: secondsOf(samples, rate) })
  const inside =
    silence.inside === undefined || leastSilentFrames === undefined
      ? undefined
      : {
          min: lengthOf(leastSilentFrames),
          count: silence.inside.count,
          list: silence.inside.list.map((stretch) => ({ start: stretch.start + start, ...lengthOf(stretch.length) })),
        }
  return {
    ...(under === undefined ? { digital: true as const } : { under }),
    head: lengthOf(silence.head),
    tail: lengthOf(silence.tail),
    ...(inside === undefined ? {} : { inside }),
  }
}

/** Why a loudness or a range is not there: the reason, and the sentence that says it. */
type Why = Pick<AudioNotRun, "reason" | "detail">

/** What the loudness of a sound was asked of: its geometry, and the weights of its channels where they are known. */
type LoudnessAsked = { channels: number; rate: number; weights?: readonly number[] }

/** The loudness, its range and what of them was not taken. */
type LoudnessShaped = { loudness: AudioLoudness; loudness_range: AudioLoudnessRange; notRun: AudioNotRun[] }

/** A count as a sentence writes it. */
function counted(count: number): string {
  return count.toLocaleString("en-US")
}

/** A count of samples as a sentence writes it. */
function samplesOf(count: number): string {
  return count === 1 ? "1 sample" : `${counted(count)} samples`
}

/** Why no meter of the loudness ran: the channels are not told apart, or the rate is too low. */
function whyNoMeter({ channels, rate, weights }: LoudnessAsked): Why {
  if (weights === undefined) {
    const detail =
      channels === 1
        ? "The stream has 1 channel and names no layout the package knows, so whether it is a surround, or carries low frequencies alone, is not known."
        : `The stream has ${channels} channels and names no layout the package knows, so which of them is a surround, and which carries low frequencies alone, is not known.`
    return { reason: "unknown_layout", detail }
  }
  return {
    reason: "low_rate",
    detail: `The stream has ${samplesOf(rate)} a second, and the K-weighting is given from ${counted(LEAST_K_WEIGHTED_RATE)} on: under that, half the rate is under the frequency its shelf turns at.`,
  }
}

/** How a sentence names the blocks or the windows of a meter, and how its gate keeps one. */
type GateWords = { one: string; many: string; of: string; gate: "above" | "at or above" }

/** The blocks of the loudness. */
const BLOCKS: GateWords = { one: "block", many: "blocks", of: "400 milliseconds", gate: "above" }

/** The windows of the loudness range. */
const WINDOWS: GateWords = { one: "window", many: "windows", of: "3 seconds", gate: "at or above" }

/** Why the gates of a meter gave no number: the sound holds no block or window whole, or none is past the gate. */
function whyNoNumber(whole: number, frames: number, words: GateWords): Why {
  if (whole === 0) {
    const detail = `The sound holds ${samplesOf(frames)}, fewer than one ${words.one} of ${words.of}.`
    return { reason: "too_short", detail }
  }
  const gate = `${words.gate} the gate at ${ABSOLUTE_GATE} LUFS`
  const detail =
    whole === 1
      ? `The sound's one ${words.one} is not ${gate}.`
      : `None of the sound's ${counted(whole)} ${words.many} is ${gate}.`
  return { reason: "under_the_gate", detail }
}

/** What a gate left, as a result gives it. */
function gatedOf({ whole, above, kept, gate }: Gated & { whole: number }) {
  return { whole, above, kept, ...(gate === undefined ? {} : { relative_gate: rounded(gate, LEVEL_DIGITS) }) }
}

/** The loudness and its range of a sound: from `measured` where a meter ran, and otherwise why none did. */
export function loudnessShaped(asked: LoudnessAsked, measured?: LoudnessMeasure): LoudnessShaped {
  const weights = asked.weights === undefined ? {} : { weights: [...asked.weights] }
  if (measured === undefined) {
    const why = whyNoMeter(asked)
    return {
      loudness: { method: LOUDNESS_METHOD, ...weights, absent: { integrated: why.detail } },
      loudness_range: { method: RANGE_METHOD, absent: { range: why.detail } },
      notRun: [
        { what: "loudness", ...why },
        { what: "loudness_range", ...why },
      ],
    }
  }
  const { frames, blocks, windows } = measured
  const notRun: AudioNotRun[] = []
  const loudness: AudioLoudness = {
    method: LOUDNESS_METHOD,
    k_weighting: asked.rate === PRINTED_RATE ? "printed" : "transformed",
    ...weights,
    blocks: gatedOf(blocks),
  }
  if (blocks.integrated === undefined) {
    const why = whyNoNumber(blocks.whole, frames, BLOCKS)
    loudness.absent = { integrated: why.detail }
    notRun.push({ what: "loudness", ...why })
  } else loudness.integrated = rounded(blocks.integrated, LEVEL_DIGITS)

  const loudnessRange: AudioLoudnessRange = { method: RANGE_METHOD, windows: gatedOf(windows) }
  if (windows.range === undefined) {
    const why = whyNoNumber(windows.whole, frames, WINDOWS)
    loudnessRange.absent = { range: why.detail }
    notRun.push({ what: "loudness_range", ...why })
  } else {
    loudnessRange.range = rounded(windows.range, LEVEL_DIGITS)
    loudnessRange.low = rounded(windows.low!, LEVEL_DIGITS)
    loudnessRange.high = rounded(windows.high!, LEVEL_DIGITS)
  }
  return { loudness, loudness_range: loudnessRange, notRun }
}
