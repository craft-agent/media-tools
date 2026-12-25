import { ToolError } from "../errors"
import type { Cut } from "../result"
import type { Geometry, SampleStore, TakeSamples } from "../samples/sound"
import { LEAST_K_WEIGHTED_RATE } from "./kweighting"
import { magnitudeOf } from "./level"
import { measureLoudness } from "./loudness"
import { FULL_SCALE_OF_FLOATING, fullScaleOfWhole, measurePlain, type PlainMeasure } from "./plain"
import type { AudioNotRun, AudioReadInput, AudioReadOutput } from "./schemas"
import { channelsOf, fullScaleOf, loudnessShaped, overallOf, secondsOf, silenceOf } from "./shaped"
import { measureTruePeak } from "./truepeak"
import { sampleAt, windowOf, windowed } from "./window"

/** What of a call's arguments the meters go by: its window and how it tells silence. */
export type MeterArguments = Pick<AudioReadInput, "start" | "end" | "silence_under" | "min_silence">

/** How the samples of a sound are measured, beside its geometry. */
export type MetersHow = {
  args: MeterArguments
  limit: number
  store?: SampleStore
  /** The weight of each channel for the loudness; none where the channels are not told apart. */
  weights?: readonly number[]
}

/** The parts of a result that the samples give. */
type Measures = Required<
  Pick<
    AudioReadOutput,
    "samples" | "peak" | "true_peak" | "rms" | "loudness" | "loudness_range" | "channels" | "full_scale" | "silence"
  >
>

/** What the samples gave: the parts of a result, what of them was not taken, and what the meters left off each list. */
export type Metered = { parts: Measures; notRun: AudioNotRun[]; left: Cut }

/** How many runs and stretches the meter counted and did not keep for their lists. */
function leftOf({ fullScale, silence }: PlainMeasure): Cut {
  const left: Cut = {}
  const runs = fullScale.runs - fullScale.list.length
  if (runs > 0) left["full_scale.list"] = runs
  const stretches = silence.inside === undefined ? 0 : silence.inside.count - silence.inside.list.length
  if (stretches > 0) left["silence.inside.list"] = stretches
  return left
}

/**
 * The meters of a sound of a geometry: `take` is handed the pieces of the whole sound, of which those in the
 * call's window are measured, and `done` gives the measures once all of them went by. A window that holds no
 * sample is refused at once; a sound of no sample, and a window past its last, by `done`.
 */
export function metersOf({ rate, channels }: Geometry, how: MetersHow): { take: TakeSamples; done(): Metered } {
  const { args, limit, store, weights } = how
  const window = windowOf(args, rate)
  const leastSilentFrames = args.min_silence === undefined ? undefined : Math.max(1, sampleAt(args.min_silence, rate))
  const plain = measurePlain({
    channels,
    fullScale: store?.numbers === "whole" ? fullScaleOfWhole(store.bits) : FULL_SCALE_OF_FLOATING,
    silentUnder: args.silence_under === undefined ? undefined : magnitudeOf(args.silence_under),
    leastSilentFrames,
    keep: limit,
  })
  const truePeak = measureTruePeak(channels)
  const loudness =
    weights !== undefined && rate >= LEAST_K_WEIGHTED_RATE ? measureLoudness({ rate, weights }) : undefined
  const cut = windowed(window, channels, (piece) => {
    plain.take(piece)
    truePeak.take(piece)
    loudness?.take(piece)
  })

  return {
    take: cut.take,
    done() {
      const decoded = cut.seen()
      if (decoded === 0) {
        throw new ToolError("invalid_argument", "The sound holds no sample, so there is nothing to measure.")
      }
      if (window.start >= decoded) {
        throw new ToolError(
          "invalid_argument",
          `The window starts at sample ${window.start.toLocaleString("en-US")}, and the sound holds ${decoded.toLocaleString("en-US")}.`,
        )
      }
      const measured = plain.done()
      const truePeaks = truePeak.done()
      const shaped = loudnessShaped({ channels, rate, weights }, loudness?.done())
      const overall = overallOf(measured, truePeaks)
      const silence = { rate, start: window.start, under: args.silence_under, leastSilentFrames }
      const parts: Measures = {
        samples: {
          decoded,
          start: window.start,
          measured: cut.handed(),
          seconds: secondsOf(cut.handed(), rate),
          ...(window.end !== undefined && window.end > decoded ? { end_cut: true as const } : {}),
        },
        ...overall,
        loudness: shaped.loudness,
        loudness_range: shaped.loudness_range,
        channels: channelsOf(measured, truePeaks),
        full_scale: fullScaleOf(measured, store, window.start),
        silence: silenceOf(measured, silence),
      }
      return { parts, notRun: shaped.notRun, left: leftOf(measured) }
    },
  }
}
