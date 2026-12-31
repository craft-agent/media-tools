import { ToolError } from "../../errors"
import { MAX_SAMPLE_MAGNITUDE, refuseLongWritten } from "../../samples/limits"
import { exp10 } from "../level"
import { MAX_STEP, rowsOf, type Rows } from "./kernel"
import { framesOf, refuseLargeMade, roomFor, type Pause, type Sound } from "./sound"

/** The farthest from 0 a pitch is moved, in semitones: 8 octaves, a step of 256. */
export const MAX_SEMITONES = 96

/** The semitones of an octave. */
const SEMITONES_PER_OCTAVE = 12

/** The base-10 logarithm of 2. */
const LOG10_OF_2 = 0.3010299956639812

/** The coefficients a piece goes through, between two of which a call is waited for. */
const PIECE_TAPS = 16_777_216

/** The new frames of a resampling: how many they are, and where each stands in the sound it is made of. */
type Resampling = {
  count: number
  /** The input samples from one new sample to the next. */
  step: number
  /** The whole input frame new frame `n` stands at or past. */
  wholeOf: (n: number) => number
  /** How far past that frame new frame `n` stands, from 0 up to 1. */
  fractionOf: (n: number, whole: number) => number
}

/**
 * Makes the new frames from `start` up to the one before `end`: each sample is the input under the row of the phase
 * before its instant and under the row after it, and between the two by how far the instant lies from each.
 */
function filterFrames(
  sound: Sound,
  { taps, phases, rows }: Rows,
  { wholeOf, fractionOf }: Resampling,
  made: Float64Array,
  start: number,
  end: number,
): void {
  const { channels, samples } = sound
  const frames = framesOf(sound)
  const width = 2 * taps
  for (let n = start; n < end; n++) {
    const whole = wholeOf(n)
    const at = fractionOf(n, whole) * phases
    // The fraction is under 1, so `at` is under `phases`, and the phase after `p` is a row of the table too.
    const p = Math.floor(at)
    const f = at - p
    const lower = p * width
    const upper = lower + width
    const first = whole - taps + 1
    // What lies outside the sound is 0, and is skipped.
    const from = Math.max(0, first)
    const to = Math.min(frames, first + width)
    for (let c = 0; c < channels; c++) {
      let one = 0
      let other = 0
      for (let i = from; i < to; i++) {
        const x = samples[i * channels + c]!
        one += x * rows[lower + (i - first)]!
        other += x * rows[upper + (i - first)]!
      }
      const sample = one + f * (other - one)
      if (!(Math.abs(sample) <= MAX_SAMPLE_MAGNITUDE)) refuseLargeMade(n, c)
      made[n * channels + c] = sample
    }
  }
}

/** The samples of a sound read through the filter at the instants of a resampling, in the channels of the sound. */
async function filtered(sound: Sound, resampling: Resampling, pause: Pause | undefined): Promise<Float64Array> {
  const { count, step } = resampling
  const { channels } = sound
  refuseLongWritten(count * channels)
  const rows = rowsOf(step > 1 ? step : 1)
  const made = roomFor(count * channels)
  const piece = Math.max(1, Math.floor(PIECE_TAPS / (2 * rows.taps * channels)))
  for (let start = 0; start < count; start += piece) {
    if (start > 0) await pause?.()
    filterFrames(sound, rows, resampling, made, start, Math.min(start + piece, count))
  }
  return made
}

/**
 * The sound at another rate: its pitch and its duration stay. Its samples are read through the filter at the
 * instants of the new rate, as many as its duration takes, a part of one counting as one, and where the rate goes
 * down, what lies over half the new rate is filtered out. A rate that goes down by more than a factor of 256 is
 * refused, and so is a sound too long to write, before anything is made. A sound that has the rate already is given
 * back as it is, and no sample passes through the filter. `pause` is waited for between the pieces the sound is
 * made in, so that a call's time and its cancellation arrive.
 */
export async function rated(sound: Sound, rate: number, pause?: Pause): Promise<Sound> {
  const a = sound.rate
  const b = rate
  if (a === b) return sound
  const step = a / b
  if (step > MAX_STEP) {
    const message =
      `The rate goes from ${a.toLocaleString("en-US")} to ${b.toLocaleString("en-US")} samples a second, ` +
      `down by more than the factor of ${MAX_STEP} a change of rate goes by.`
    throw new ToolError("invalid_argument", message, { details: { sample_rate: [a, b], limit_factor: MAX_STEP } })
  }
  // The places are taken in whole numbers, `n * a` over `b`, so that no error adds up along the sound.
  const resampling: Resampling = {
    count: Math.ceil((framesOf(sound) * b) / a),
    step,
    wholeOf: (n) => Math.floor((n * a) / b),
    fractionOf: (n, whole) => (n * a - whole * b) / b,
  }
  return { ...sound, rate: b, samples: await filtered(sound, resampling, pause) }
}

/**
 * The sound with its pitch moved by so many semitones, by resampling: its rate stays, and its duration is divided
 * by two to the power of a twelfth of them. A sound too long to write is refused before anything is made. A pitch
 * moved by 0 gives the sound back as it is. `pause` is waited for between the pieces the sound is made in.
 */
export async function pitched(sound: Sound, semitones: number, pause?: Pause): Promise<Sound> {
  if (semitones === 0) return sound
  const step = stepOfSemitones(semitones)
  if (step > MAX_STEP) {
    throw new ToolError("internal_error", `A change of pitch is by ${MAX_SEMITONES} semitones at most.`)
  }
  const resampling: Resampling = {
    count: Math.ceil(framesOf(sound) / step),
    step,
    wholeOf: (n) => Math.floor(n * step),
    fractionOf: (n, whole) => n * step - whole,
  }
  return { ...sound, samples: await filtered(sound, resampling, pause) }
}

/** Two to the power of a twelfth of so many semitones: the step of a change of pitch. A whole octave is exact. */
export function stepOfSemitones(semitones: number): number {
  const octaves = Math.floor(semitones / SEMITONES_PER_OCTAVE)
  const left = semitones - SEMITONES_PER_OCTAVE * octaves
  let step = exp10((left / SEMITONES_PER_OCTAVE) * LOG10_OF_2)
  for (let octave = 0; octave < octaves; octave++) step = step * 2
  for (let octave = 0; octave > octaves; octave--) step = step / 2
  return step
}
