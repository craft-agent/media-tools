import { rounded } from "./level"
import type { AudioReadInput, AudioReadOutput, AudioThreshold } from "./schemas"

/** Why a number is not held against a threshold where nothing was measured. */
const NOT_READ = "The samples were not read."

/** The numbers of a result that a threshold is held against, as far as the result has them. */
export type Held = Pick<AudioReadOutput, "loudness" | "true_peak" | "peak">

/**
 * A number in whole hundredths, the decimals a level and a threshold have, so that no rounding of a difference
 * decides whether a number meets a threshold.
 */
function hundredths(value: number): number {
  return rounded(value * 100, 0)
}

/** The answer to the target of the loudness. */
function targetAnswer(given: number, tolerance: number, { loudness }: Held): AudioThreshold {
  const answer = { name: "target_loudness" as const, given, tolerance }
  const measured = loudness?.integrated
  if (measured === undefined) return { ...answer, absent: { measured: loudness?.absent?.integrated ?? NOT_READ } }
  return { ...answer, measured, met: Math.abs(hundredths(measured) - hundredths(given)) <= hundredths(tolerance) }
}

/** The answer to a threshold that names the highest level allowed. */
function ceilingAnswer(
  name: "max_true_peak" | "max_sample_peak",
  given: number,
  peak: Held["true_peak"],
): AudioThreshold {
  const measured = peak?.level
  if (measured === undefined) return { name, given, absent: { measured: peak?.absent?.level ?? NOT_READ } }
  return { name, given, measured, met: hundredths(measured) <= hundredths(given) }
}

/**
 * The answers to the thresholds a call gave: the loudness first, then the true peak, then the sample peak. None
 * where the call gave none.
 */
export function thresholdsOf(args: AudioReadInput, measured: Held): AudioThreshold[] | undefined {
  const { target_loudness: target, max_true_peak: truePeak, max_sample_peak: samplePeak } = args
  const answers = [
    ...(target === undefined ? [] : [targetAnswer(target, args.loudness_tolerance ?? 0, measured)]),
    ...(truePeak === undefined ? [] : [ceilingAnswer("max_true_peak", truePeak, measured.true_peak)]),
    ...(samplePeak === undefined ? [] : [ceilingAnswer("max_sample_peak", samplePeak, measured.peak)]),
  ]
  return answers.length === 0 ? undefined : answers
}
