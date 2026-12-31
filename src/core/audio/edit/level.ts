import { ToolError } from "../../errors"
import { MAX_SAMPLE_MAGNITUDE } from "../../samples/limits"
import { LEAST_K_WEIGHTED_RATE } from "../kweighting"
import { weightsOfSound } from "../layouts"
import { measureLoudness } from "../loudness"
import { loudnessShaped, peakOf, truePeakOf } from "../shaped"
import { measureTruePeak } from "../truepeak"
import { MAX_GAIN, factorOf, gained } from "./gain"
import { framesOf, refuseLargeMade, roomFor, type Sound } from "./sound"

/** The measures a sound can be brought to a level by. */
export const LEVEL_MEASURES = ["peak", "true_peak", "loudness"] as const

/** One of {@link LEVEL_MEASURES}. */
export type LevelMeasure = (typeof LEVEL_MEASURES)[number]

/** The level a sound is brought to: by which measure, to which target, and under which ceiling of the true peak. */
export type Level = { measure: LevelMeasure; target: number; ceiling?: number }

/** What bringing a sound to a level did. */
export type Leveled = {
  sound: Sound
  /** The measure before the gain and after it, as the read gives it. */
  before: number
  after: number
  /** The gain that was applied, a whole number of hundredths of a decibel. */
  decibels: number
  /** Whether the measure after lies within a hundredth of the target, and for a peak not over it. */
  reached: boolean
  /** Whether the ceiling held the gain under what the target takes. */
  limited: boolean
  /** With a ceiling: the true peak before the gain and after it. */
  truePeak?: { before: number; after: number }
}

/** The frames of a piece the sound is measured in, between two of which a call is waited for. */
const PIECE_FRAMES = 262_144

/** The hundredths of a decibel in a decibel: the step of a level and of the gain that reaches one. */
const HUNDREDTHS = 100

/** What a sound measures for a level. */
type Measures = {
  /** The measure the level goes by, as the read gives it. */
  value: number
  /** The level of the true peak, under a ceiling. */
  truePeak?: number
}

/** A level in whole hundredths of a decibel, of one of two decimals at most. */
function hundredths(level: number): number {
  return Math.round(level * HUNDREDTHS)
}

/** The refusal of a peak of a sound whose samples are all 0. */
function silent(measure: LevelMeasure): ToolError {
  const message = "The sound is silent, so it has no peak a gain could bring to a level."
  return new ToolError("invalid_argument", message, { details: { measure } })
}

/**
 * Measures a sound for a level, going through it once: the measure of the target, and the true peak where there is a
 * ceiling. With `decibels`, the sound is measured as that gain would leave it, and its samples stay as they are;
 * `held` says that the gain is all the ceiling allows, under what the target takes. A sound that does not have the
 * measure of the target, or that the gain would leave without it, is refused.
 */
async function measuresOf(
  sound: Sound,
  { measure, ceiling }: Level,
  pause: (() => void | Promise<void>) | undefined,
  decibels?: number,
  held?: boolean,
): Promise<Measures> {
  const { rate, channels, samples } = sound
  const weights = measure === "loudness" ? weightsOfSound(sound.names, channels) : undefined
  const loudness =
    weights !== undefined && rate >= LEAST_K_WEIGHTED_RATE ? measureLoudness({ rate, weights }) : undefined
  const truePeakMeter = measure === "true_peak" || ceiling !== undefined ? measureTruePeak(channels) : undefined
  let samplePeak = 0
  const frames = framesOf(sound)
  const gain =
    decibels === undefined
      ? undefined
      : { factor: factorOf(decibels), scratch: roomFor(Math.min(frames, PIECE_FRAMES) * channels) }
  for (let start = 0; start < frames; start += PIECE_FRAMES) {
    if (start > 0) await pause?.()
    let piece = samples.subarray(start * channels, (start + PIECE_FRAMES) * channels)
    if (gain !== undefined) {
      const made = gain.scratch.subarray(0, piece.length)
      for (let index = 0; index < piece.length; index++) {
        const product = piece[index]! * gain.factor
        if (!(Math.abs(product) <= MAX_SAMPLE_MAGNITUDE)) {
          refuseLargeMade(start + Math.floor(index / channels), index % channels)
        }
        made[index] = product
      }
      piece = made
    }
    if (measure === "peak") {
      for (let index = 0; index < piece.length; index++) samplePeak = Math.max(samplePeak, Math.abs(piece[index]!))
    }
    truePeakMeter?.take(piece)
    loudness?.take(piece)
  }

  const truePeakMagnitude =
    truePeakMeter === undefined ? 0 : Math.max(...truePeakMeter.done().map((channel) => channel.peak))
  const truePeakLevel = truePeakOf({ peak: truePeakMagnitude }).level
  const truePeak = ceiling === undefined || truePeakLevel === undefined ? {} : { truePeak: truePeakLevel }

  if (measure === "loudness") {
    const shaped = loudnessShaped({ channels, rate, weights }, loudness?.done())
    const value = shaped.loudness.integrated
    if (value === undefined) {
      const { reason, detail } = shaped.notRun.find(({ what }) => what === "loudness")!
      if (decibels === undefined) {
        const message = `The sound has no integrated loudness a gain could bring to a level: ${detail}`
        throw new ToolError("invalid_argument", message, { details: { measure, reason } })
      }
      const all = held ? ", all that `max_true_peak` allows," : ""
      const message = `A gain of ${decibels} dB${all} would leave the sound no integrated loudness: ${detail}`
      throw new ToolError("invalid_argument", message, { details: { measure, reason, decibels } })
    }
    return { value, ...truePeak }
  }
  const value = measure === "peak" ? peakOf(samplePeak).level : truePeakLevel
  if (value === undefined) throw silent(measure)
  return { value, ...truePeak }
}

/**
 * The sound brought to a level by one gain, measured before it and after it, each measure as the read gives it. The
 * gain is the target less the measure before, and under a ceiling at most the ceiling less the true peak before. The
 * sound is measured as a gain would leave it before the gain is kept, and the gain is a hundredth less for as long as
 * a peak reads past its target or its ceiling. The samples handed in are changed and given back; where this throws,
 * they are as they were. `pause` is waited for between the pieces the sound is measured in, so that a call's time and
 * its cancellation arrive.
 */
export async function leveled(sound: Sound, level: Level, pause?: () => void | Promise<void>): Promise<Leveled> {
  const { measure, target, ceiling } = level
  const before = await measuresOf(sound, level, pause)
  // In hundredths of a decibel: the gain the target takes, and the most the ceiling allows.
  let own = hundredths(target) - hundredths(before.value)
  let allowed = ceiling === undefined ? Infinity : hundredths(ceiling) - hundredths(before.truePeak!)
  for (;;) {
    const count = Math.min(own, allowed)
    const decibels = count / HUNDREDTHS
    const limited = allowed < own
    if (Math.abs(decibels) > MAX_GAIN) {
      const takes = limited ? "Holding the true peak to the ceiling" : "The level"
      const message = `${takes} takes a gain of ${decibels} dB, and a gain is from -${MAX_GAIN} to ${MAX_GAIN} dB.`
      throw new ToolError("invalid_argument", message, {
        details: {
          measure,
          measure_before: before.value,
          ...(limited ? { true_peak_before: before.truePeak! } : {}),
          decibels,
        },
      })
    }
    const after = await measuresOf(sound, level, pause, decibels, limited)
    const pastTarget = measure !== "loudness" && hundredths(after.value) > hundredths(target)
    const pastCeiling = ceiling !== undefined && hundredths(after.truePeak!) > hundredths(ceiling)
    if (pastTarget) own = count - 1
    if (pastCeiling) allowed = count - 1
    if (pastTarget || pastCeiling) continue
    const short = hundredths(target) - hundredths(after.value)
    return {
      sound: gained(sound, decibels),
      before: before.value,
      after: after.value,
      decibels,
      reached: short === 0 || short === 1 || (measure === "loudness" && short === -1),
      limited,
      ...(ceiling === undefined ? {} : { truePeak: { before: before.truePeak!, after: after.truePeak! } }),
    }
  }
}
