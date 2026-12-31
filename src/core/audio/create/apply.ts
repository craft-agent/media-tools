import { ToolError, isToolError } from "../../errors"
import { faded } from "../edit/fade"
import { gained } from "../edit/gain"
import { RESAMPLER } from "../edit/kernel"
import { leveled } from "../edit/level"
import { looped, type Looped } from "../edit/loop"
import { matrixed } from "../edit/matrices"
import { appended, padded, ranged, reversed } from "../edit/moves"
import { pitched, rated } from "../edit/resample"
import { framesOf, meanSquareOf, type Pause, type Sound } from "../edit/sound"
import { SPEED_METHOD, sped } from "../edit/speed"
import { layoutOfChannels } from "../layouts"
import type { AudioRms } from "../schemas"
import { rmsOfMean, secondsOf } from "../shaped"
import { sampleAt } from "../window"
import type { Operation, Unit } from "./operations"
import type { AudioCreateOutput } from "./schemas"

/** What an operation did, as a result gives it. */
export type RanOperation = AudioCreateOutput["operations"][number]

/** The sound an `append` joins, and its place among the sources of the call. */
export type Joined = { sound: Sound; source: number }

/** What the operations of a call are applied with. */
export type ApplyHow = {
  /** Gives the sound the `append` at `place`, counted from 1, joins. Asked once for each, when its turn comes. */
  joined: (place: number) => Joined | Promise<Joined>
  /**
   * Called before each operation with its place, counted from 1, and waited for: what it throws stops the
   * operations.
   */
  before?: (place: number) => void | Promise<void>
  /** Waited for between the pieces of an operation that goes through the sound more than once. */
  pause?: Pause
  /** The most seams of a loop that are listed. */
  limit: number
}

/** What one operation gave: the sound, what it did, without the length it left, and what its lists left out. */
type Step = { sound: Sound; did: Omit<RanOperation, "samples" | "seconds">; left?: number }

/** A place or a length of an operation in frames of the sound at its step. */
function framesAt(value: number, unit: Unit, rate: number): number {
  return unit === "samples" ? value : sampleAt(value, rate)
}

/** The RMS level over the samples of all channels of a sound. */
function rmsOfSound(sound: Sound): AudioRms {
  const meanSquare = meanSquareOf(sound)
  // Only a mean square of 0 needs to know whether the samples are, or only their squares.
  return rmsOfMean(meanSquare, meanSquare === 0 && sound.samples.every((sample) => sample === 0))
}

/** The seams of a loop as a result gives them. */
function seamsSaid({ seams: count, largest_step, list }: Looped): NonNullable<RanOperation["seams"]> {
  return {
    count,
    ...(largest_step === undefined ? {} : { largest_step }),
    list: list.map(({ start, end, largest_step }) => ({ start_sample: start, end_sample: end, largest_step })),
  }
}

/** One operation applied to a sound, with the sound it joins where it is an `append`. */
async function ranOn(
  sound: Sound,
  operation: Operation,
  joined: Joined | undefined,
  { pause, limit }: ApplyHow,
): Promise<Step> {
  switch (operation.op) {
    case "range": {
      const { unit, start, end } = operation
      const held = framesOf(sound)
      const from = start === undefined ? 0 : framesAt(start, unit, sound.rate)
      const to = end === undefined ? undefined : framesAt(end, unit, sound.rate)
      const ends = to === undefined ? {} : { end_sample: to, ...(to > held ? { end_cut: true as const } : {}) }
      return { sound: ranged(sound, { start: from, end: to }), did: { ...operation, start_sample: from, ...ends } }
    }
    case "pad": {
      const before = framesAt(operation.before, operation.unit, sound.rate)
      const after = framesAt(operation.after, operation.unit, sound.rate)
      return {
        sound: padded(sound, { before, after }),
        did: { ...operation, before_samples: before, after_samples: after },
      }
    }
    case "fade": {
      const { direction, curve } = operation
      const frames = framesAt(operation.length, operation.unit, sound.rate)
      return { sound: faded(sound, { direction, frames, curve }), did: { ...operation, length_samples: frames } }
    }
    case "gain":
      return { sound: gained(sound, operation.decibels), did: { ...operation } }
    case "level": {
      const { measure, target, max_true_peak: ceiling } = operation
      const made = await leveled(sound, { measure, target, ceiling }, pause)
      const { before, decibels, after, reached, limited, truePeak } = made
      return {
        sound: made.sound,
        did: {
          ...operation,
          measure_before: before,
          decibels,
          measure_after: after,
          reached,
          ...(limited ? { limited_by: "max_true_peak" as const } : {}),
          ...(truePeak === undefined ? {} : { true_peak_before: truePeak.before, true_peak_after: truePeak.after }),
        },
      }
    }
    case "reverse":
      return { sound: reversed(sound), did: { ...operation } }
    case "channels": {
      const rms_before = rmsOfSound(sound)
      const made = matrixed(sound, operation.matrix)
      const layout = made.names === undefined ? undefined : layoutOfChannels(made.names)
      return {
        sound: made,
        did: {
          ...operation,
          channels: made.channels,
          ...(layout === undefined ? {} : { channel_layout: layout }),
          rms_before,
          rms_after: rmsOfSound(made),
        },
      }
    }
    case "rate":
    case "pitch": {
      const made =
        operation.op === "rate"
          ? await rated(sound, operation.sample_rate, pause)
          : await pitched(sound, operation.semitones, pause)
      return { sound: made, did: { ...operation, ...(made === sound ? {} : { resampler: RESAMPLER }) } }
    }
    case "speed": {
      const made = await sped(sound, operation.factor, pause)
      return { sound: made, did: { ...operation, ...(made === sound ? {} : { method: SPEED_METHOD }) } }
    }
    case "loop": {
      const { unit, curve } = operation
      const frames = framesAt(operation.length, unit, sound.rate)
      const crossfade = framesAt(operation.crossfade, unit, sound.rate)
      if (operation.crossfade > 0 && crossfade === 0) {
        const message =
          "The crossfade holds no sample: a crossfade takes at least one, and a loop without one gives none."
        throw new ToolError("invalid_argument", message)
      }
      const made = looped(sound, { frames, crossfade, curve }, limit)
      const seams = seamsSaid(made)
      return {
        sound: made.sound,
        did: {
          ...operation,
          length_samples: frames,
          crossfade_samples: crossfade,
          period_samples: framesOf(sound) - crossfade,
          seams,
        },
        left: seams.count - seams.list.length,
      }
    }
    case "append": {
      const { op, unit, gap } = operation
      const { sound: next, source } = joined!
      const gapFrames = unit === undefined ? 0 : framesAt(gap, unit, sound.rate)
      return {
        sound: appended(sound, next, gapFrames),
        did: { op, source, ...(unit === undefined ? {} : { unit }), gap, gap_samples: gapFrames },
      }
    }
  }
}

/** A refusal said with the place and the name of the operation it is of, which its details name too. */
export function atOperation(place: number, op: Operation["op"], error: ToolError): ToolError {
  return new ToolError(error.code, `Operation ${place} (${op}): ${error.message}`, {
    cause: error,
    details: { operation: place, ...error.details },
  })
}

/**
 * A sound with the operations of a call applied to it in their order, what each did, and how many seams its loops
 * did not list. The sound handed in is used up. An operation the sound at its step refuses, or a sound that cannot
 * be joined to it, is a mistake of the call, said with the operation's place and name. What `joined` throws is
 * thrown as it is.
 */
export async function applied(
  sound: Sound,
  operations: readonly Operation[],
  how: ApplyHow,
): Promise<{ sound: Sound; ran: RanOperation[]; left: number }> {
  const ran: RanOperation[] = []
  let left = 0
  for (const [index, operation] of operations.entries()) {
    const place = index + 1
    await how.before?.(place)
    const joined = operation.op === "append" ? await how.joined(place) : undefined
    try {
      const step = await ranOn(sound, operation, joined, how)
      // The sound that was replaced is held no longer.
      sound = step.sound
      left += step.left ?? 0
      const samples = framesOf(sound)
      ran.push({ ...step.did, samples, seconds: secondsOf(samples, sound.rate) })
    } catch (error) {
      if (!isToolError(error) || error.code !== "invalid_argument") throw error
      throw atOperation(place, operation.op, error)
    }
  }
  return { sound, ran, left }
}
