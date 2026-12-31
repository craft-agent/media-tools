import { ToolError } from "../../errors"
import { MAX_SAMPLE_MAGNITUDE, refuseLongWritten } from "../../samples/limits"
import { type Curve, fadeIn } from "./curves"
import { framesOf, refuseLargeMade, roomFor, sampleCount, type Sound } from "./sound"

/** One seam of a loop: the frame a repetition starts at, the one its crossfade ends before, and its largest step. */
export type Seam = { start: number; end: number; largest_step: number }

/** A loop: the frames of the result, the frames of each crossfade, and its curve where it has a crossfade. */
export type Loop = { frames: number; crossfade: number; curve?: Curve }

/**
 * What a loop gave: the sound, how many seams it has, the largest step across any of them, and the seams from the
 * first on, as many as were asked for.
 */
export type Looped = {
  sound: Sound
  seams: number
  largest_step?: number
  list: Seam[]
}

/** Refuses a loop of a sound of so many frames that cannot be made, before anything is. */
function refuseLoop({ frames: length, crossfade, curve }: Loop, held: number, channels: number): void {
  if (![length, crossfade].every((value) => Number.isInteger(value) && value >= 0)) {
    throw new ToolError("internal_error", "A length and a crossfade of a loop are whole numbers of samples.")
  }
  if (crossfade > 0 !== (curve !== undefined)) {
    throw new ToolError("internal_error", "A loop has a curve where it has a crossfade, and none where it has none.")
  }
  if (held === 0) throw new ToolError("internal_error", "A loop repeats a sound that holds a sample.")
  if (length === 0) throw new ToolError("invalid_argument", "The loop holds no sample: a loop takes at least one.")
  if (crossfade > Math.floor(held / 2)) {
    const of = held.toLocaleString("en-US")
    const message = `The crossfade takes ${sampleCount(crossfade)}, more than half of the sound, which has ${of}.`
    throw new ToolError("invalid_argument", message, { details: { frames: held } })
  }
  refuseLongWritten(length * channels)
}

/**
 * Makes the head of the second repetition, up to `end` frames of it: the last frames of the sound going out as its
 * first ones come in.
 */
function crossfadeInto(made: Float64Array, sound: Sound, crossfade: number, curve: Curve, end: number): void {
  const { samples, channels } = sound
  const period = framesOf(sound) - crossfade
  const weights = roomFor(crossfade)
  for (let i = 0; i < crossfade; i++) weights[i] = fadeIn(curve, i, crossfade)
  for (let i = 0; i < end; i++) {
    const come = weights[i]!
    // A fade out is a fade in run backward.
    const go = weights[crossfade - 1 - i]!
    for (let c = 0; c < channels; c++) {
      const sample = samples[(period + i) * channels + c]! * go + samples[i * channels + c]! * come
      if (!(Math.abs(sample) <= MAX_SAMPLE_MAGNITUDE)) refuseLargeMade(period + i, c)
      made[(period + i) * channels + c] = sample
    }
  }
}

/** The samples of a loop of `length` frames. Every repetition after the first is the second over again. */
function repeated(sound: Sound, { frames: length, crossfade, curve }: Loop): Float64Array {
  const { samples, channels } = sound
  const period = framesOf(sound) - crossfade
  const made = roomFor(length * channels)
  made.set(samples.subarray(0, Math.min(length, period) * channels))
  if (length <= period) return made
  const second = Math.min(length - period, period)
  made.set(samples.subarray(0, second * channels), period * channels)
  if (curve !== undefined) crossfadeInto(made, sound, crossfade, curve, Math.min(crossfade, second))
  let filled = period + second
  while (filled < length) {
    // What is there from the second repetition on is whole repetitions, so it is copied on as it stands.
    const more = Math.min(filled - period, length - filled)
    made.copyWithin(filled * channels, period * channels, (period + more) * channels)
    filled += more
  }
  return made
}

/**
 * The largest magnitude of the difference of two neighbouring samples of a channel across a seam: of the step into
 * it, of the steps inside it, and of the step out of it where the result goes on.
 */
function largestStep(made: Float64Array, channels: number, start: number, end: number): number {
  const stop = Math.min(made.length, (end + 1) * channels)
  let largest = 0
  for (let index = start * channels; index < stop; index++) {
    const step = Math.abs(made[index]! - made[index - channels]!)
    if (step > largest) largest = step
  }
  return largest
}

/** The seams of the samples of a loop: how many, the largest step across any, and the first `limit` of them. */
function seamsOf(made: Float64Array, channels: number, loop: Loop, period: number, limit: number) {
  const { frames: length, crossfade } = loop
  const seams = Math.floor((length - 1) / period)
  if (seams === 0) return { seams, list: [] }
  const placeOf = (k: number) => ({ start: k * period, end: Math.min(length, k * period + crossfade) })
  const stepOf = (k: number) => {
    const { start, end } = placeOf(k)
    return largestStep(made, channels, start, end)
  }
  // Every repetition from the second on holds the same samples, so every seam between the first and the last steps as
  // the second does: three seams stand for all of them, however many there are.
  const first = stepOf(1)
  const last = stepOf(seams)
  const between = seams > 2 ? stepOf(2) : first
  const list: Seam[] = Array.from({ length: Math.min(limit, seams) }, (_, index) => {
    const k = index + 1
    return { ...placeOf(k), largest_step: k === 1 ? first : k === seams ? last : between }
  })
  return { seams, largest_step: Math.max(first, between, last), list }
}

/**
 * The sound repeated until it is so many frames long, the last repetition cut there. Each repetition after the first
 * starts as many frames before the one before it ends as the crossfade has, and comes in along the curve there while
 * that one goes out along the same curve run backward. With no crossfade the repetitions follow one another as they
 * are. The rate and the channels stay, and the sound handed in is not changed. A length of no sample, a crossfade of
 * more than half of the sound and a sound too long to write are refused before anything is made. Of the seams, one
 * where each repetition after the first starts, at most `limit` are listed, and all are counted.
 */
export function looped(sound: Sound, loop: Loop, limit: number): Looped {
  const { channels } = sound
  const held = framesOf(sound)
  refuseLoop(loop, held, channels)
  const samples = repeated(sound, loop)
  return { sound: { ...sound, samples }, ...seamsOf(samples, channels, loop, held - loop.crossfade, limit) }
}
