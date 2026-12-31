import { ToolError } from "../../errors"
import { type Curve, fadeIn } from "./curves"
import { framesOf, type Sound } from "./sound"

/** A fade: in over the first samples of a sound or out over its last, so many frames long, along a curve. */
export type Fade = { direction: "in" | "out"; frames: number; curve: Curve }

/**
 * The sound with a fade, in every channel alike: in over its first frames, or out over its last as a fade in run
 * backward. The samples handed in are changed and given back. A fade of no sample, or of more than the sound has,
 * is refused.
 */
export function faded(sound: Sound, fade: Fade): Sound {
  const { direction, frames, curve } = fade
  if (direction !== "in" && direction !== "out") throw new ToolError("internal_error", "A fade runs in or out.")
  if (!Number.isInteger(frames) || frames < 0) {
    throw new ToolError("internal_error", "A length in a sound is a whole number of samples.")
  }
  if (frames === 0) throw new ToolError("invalid_argument", "The fade holds no sample: a fade takes at least one.")
  const total = framesOf(sound)
  if (frames > total) {
    const [taken, held] = [frames.toLocaleString("en-US"), total.toLocaleString("en-US")]
    const message = `The fade takes ${taken} samples and the sound has ${held}.`
    throw new ToolError("invalid_argument", message, { details: { frames: total } })
  }
  const { samples, channels } = sound
  const first = direction === "in" ? 0 : total - frames
  for (let i = 0; i < frames; i++) {
    const factor = fadeIn(curve, direction === "in" ? i : frames - 1 - i, frames)
    const start = (first + i) * channels
    for (let index = start; index < start + channels; index++) samples[index] = samples[index]! * factor
  }
  return sound
}
