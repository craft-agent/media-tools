import { ToolError } from "../../errors"
import { MAX_SAMPLE_MAGNITUDE } from "../../samples/limits"
import type { ChannelName } from "../layouts"

/**
 * A sound a tool holds to change it: "How a sound is changed" in `docs/conventions.md`. An operation takes one and
 * gives one, and may use up the one it was handed: the samples it gives may be the ones it took, changed, or a part
 * of them. A caller keeps nothing of a sound it handed to an operation.
 */
export type Sound = {
  /** Samples a second. */
  rate: number
  /** The channels of a frame. */
  channels: number
  /** The channels the sound names, in the order of a frame; left out where it names none. */
  names?: readonly ChannelName[]
  /** Every sample, the channels of a frame one after another, as numbers where full scale is 1. */
  samples: Float64Array
}

/** A number of channels as a message writes it. */
export function channelCount(channels: number): string {
  return `${channels.toLocaleString("en-US")} ${channels === 1 ? "channel" : "channels"}`
}

/**
 * Refuses a sample an operation made that is past the magnitude a sound holds, or no number, naming the frame and
 * the channel of the result it would stand at.
 */
export function refuseLargeMade(frame: number, channel: number): never {
  const message =
    "The operation gives a sample of more than 3.4e38 times full scale, the most a sound holds, " +
    `at frame ${frame} of channel ${channel}.`
  throw new ToolError("invalid_argument", message, { details: { limit_magnitude: MAX_SAMPLE_MAGNITUDE } })
}

/** The frames a sound holds. */
export function framesOf({ samples, channels }: Sound): number {
  return samples.length / channels
}

/**
 * The mean of the squares of every sample of a sound, over all its channels, added in the order the samples stand
 * in: what the RMS level of the whole sound is taken from. 0 for a sound of no sample.
 */
export function meanSquareOf({ samples }: Sound): number {
  if (samples.length === 0) return 0
  let sum = 0
  for (let index = 0; index < samples.length; index++) sum += samples[index]! * samples[index]!
  return sum / samples.length
}
