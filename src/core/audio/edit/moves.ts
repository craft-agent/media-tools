import { ToolError } from "../../errors"
import { refuseLongWritten } from "../../samples/limits"
import { channelCount, framesOf, type Sound } from "./sound"

/** Fails on a place or a length in a sound that is no whole number of 0 or more: a tool's mistake, not a call's. */
function requireWhole(value: number): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new ToolError("internal_error", "A place and a length in a sound are whole numbers of samples.")
  }
}

/**
 * The frames of a sound from `start` up to the one before `end`, or up to its last where no end is given. An end
 * past the last frame is cut to it, and a range that holds no frame is refused. The samples are a part of the ones
 * handed in, with no copy.
 */
export function ranged(sound: Sound, range: { start: number; end?: number }): Sound {
  const { start, end } = range
  requireWhole(start)
  if (end !== undefined) requireWhole(end)
  const frames = framesOf(sound)
  const stop = Math.min(end ?? frames, frames)
  if (stop <= start) {
    const ends = end === undefined ? "" : ` and ends before sample ${end.toLocaleString("en-US")}`
    const message =
      `The range holds no sample: it starts at sample ${start.toLocaleString("en-US")}${ends}, ` +
      `and the sound has ${frames.toLocaleString("en-US")}.`
    throw new ToolError("invalid_argument", message, { details: { frames } })
  }
  return { ...sound, samples: sound.samples.subarray(start * sound.channels, stop * sound.channels) }
}

/**
 * The sound with silence before it and after it: so many frames of samples that are exactly 0. A sound given
 * neither is given back as it is, and one too long to write is refused before anything is made.
 */
export function padded(sound: Sound, silence: { before: number; after: number }): Sound {
  const { before, after } = silence
  requireWhole(before)
  requireWhole(after)
  if (before === 0 && after === 0) return sound
  const total = sound.samples.length + (before + after) * sound.channels
  refuseLongWritten(total)
  const samples = new Float64Array(total)
  samples.set(sound.samples, before * sound.channels)
  return { ...sound, samples }
}

/**
 * The sound with its frames in the opposite order, the channels of each frame where they were. It is turned in place.
 */
export function reversed(sound: Sound): Sound {
  const { samples, channels } = sound
  const frames = framesOf(sound)
  for (let frame = 0; frame < Math.floor(frames / 2); frame++) {
    const near = frame * channels
    const far = (frames - 1 - frame) * channels
    for (let channel = 0; channel < channels; channel++) {
      const sample = samples[near + channel]!
      samples[near + channel] = samples[far + channel]!
      samples[far + channel] = sample
    }
  }
  return sound
}

/**
 * The sound with another after it, and between them so many frames of silence. The two have one rate and one number
 * of channels, or the call is refused: nothing is resampled or mixed down. The result keeps the names of the first.
 */
export function appended(sound: Sound, next: Sound, gap: number): Sound {
  requireWhole(gap)
  if (next.rate !== sound.rate || next.channels !== sound.channels) {
    const message =
      `The sound to append has ${next.rate.toLocaleString("en-US")} samples a second in ` +
      `${channelCount(next.channels)}, and the one it follows ${sound.rate.toLocaleString("en-US")} in ` +
      `${sound.channels.toLocaleString("en-US")}: nothing is resampled or mixed down that a call did not ask for.`
    const details = { sample_rate: [sound.rate, next.rate], channels: [sound.channels, next.channels] }
    throw new ToolError("invalid_argument", message, { details })
  }
  const after = sound.samples.length + gap * sound.channels
  const total = after + next.samples.length
  refuseLongWritten(total)
  const samples = new Float64Array(total)
  samples.set(sound.samples)
  samples.set(next.samples, after)
  return { ...sound, samples }
}
