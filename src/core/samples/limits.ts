import { ToolError } from "../errors"

/** The most samples, over its channels, of a sound whose samples are read. */
export const MAX_SOUND_SAMPLES = 2_000_000_000

/** The most samples, over its channels, of a sound a tool holds to change it, and of one it writes. */
export const MAX_WRITTEN_SAMPLES = 400_000_000

/** The most channels of a stream whose samples are read. */
export const MAX_SOUND_CHANNELS = 8

/** The most samples a second of a stream whose samples are read. */
export const MAX_SAMPLE_RATE = 192_000

/**
 * The largest magnitude of a sample that is read: the largest that 32-bit floating point holds. The squares of
 * larger samples add up past what a number holds, and no level could be taken of them.
 */
export const MAX_SAMPLE_MAGNITUDE = 3.4028234663852886e38

/** Refuses a stream with more channels, or more samples a second, than a read holds. The channels are looked at first. */
export function refuseLargeStream(stream: { channels: number; rate: number }): void {
  if (stream.channels > MAX_SOUND_CHANNELS) {
    const message = `The sound has more than ${MAX_SOUND_CHANNELS.toLocaleString("en-US")} channels, the most a read holds.`
    throw new ToolError("invalid_argument", message, { details: { limit_channels: MAX_SOUND_CHANNELS } })
  }
  if (stream.rate > MAX_SAMPLE_RATE) {
    const message = `The sound has more than ${MAX_SAMPLE_RATE.toLocaleString("en-US")} samples a second, the most a read holds.`
    throw new ToolError("invalid_argument", message, { details: { limit_sample_rate: MAX_SAMPLE_RATE } })
  }
}

/** Refuses a sound that holds a sample of a larger magnitude than a read holds, naming the frame and the channel it stands at. */
export function refuseLargeSample(frame: number, channel: number): never {
  const message = `The sound has a sample of more than 3.4e38 times full scale, the most a read holds, at frame ${frame} of channel ${channel}.`
  throw new ToolError("invalid_argument", message, { details: { limit_magnitude: MAX_SAMPLE_MAGNITUDE } })
}

/** Refuses a sound that holds more samples over its channels than a read may hold. */
export function refuseLongSound(samples: number): void {
  if (samples > MAX_SOUND_SAMPLES) {
    const message = `The sound holds more than ${MAX_SOUND_SAMPLES.toLocaleString("en-US")} samples over its channels, the most a read holds.`
    throw new ToolError("invalid_argument", message, { details: { limit_samples: MAX_SOUND_SAMPLES } })
  }
}

/** Refuses a sound that holds more samples over its channels than a tool writes. */
export function refuseLongWritten(samples: number): void {
  if (samples > MAX_WRITTEN_SAMPLES) {
    const message = `The sound holds more than ${MAX_WRITTEN_SAMPLES.toLocaleString("en-US")} samples over its channels, the most a tool writes.`
    throw new ToolError("invalid_argument", message, { details: { limit_samples: MAX_WRITTEN_SAMPLES } })
  }
}
