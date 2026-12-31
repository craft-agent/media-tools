import { describe, expect, test } from "bun:test"
import {
  MAX_SAMPLE_MAGNITUDE,
  MAX_SAMPLE_RATE,
  MAX_SOUND_CHANNELS,
  MAX_SOUND_SAMPLES,
  MAX_WRITTEN_SAMPLES,
  refuseLargeSample,
  refuseLargeStream,
  refuseLongSound,
  refuseLongWritten,
} from "./limits"

/** What each limit refuses with. */
const channels = {
  code: "invalid_argument",
  message: "The sound has more than 8 channels, the most a read holds.",
  details: { limit_channels: 8 },
}
const rate = {
  code: "invalid_argument",
  message: "The sound has more than 192,000 samples a second, the most a read holds.",
  details: { limit_sample_rate: 192_000 },
}
const length = {
  code: "invalid_argument",
  message: "The sound holds more than 2,000,000,000 samples over its channels, the most a read holds.",
  details: { limit_samples: 2_000_000_000 },
}
const written = {
  code: "invalid_argument",
  message: "The sound holds more than 400,000,000 samples over its channels, the most a tool writes.",
  details: { limit_samples: 400_000_000 },
}

/** What a call throws. */
function thrownBy(call: () => void): unknown {
  try {
    call()
  } catch (error) {
    return error
  }
}

describe("the limits of a stream", () => {
  test("let a stream at each of them pass", () => {
    expect(() => refuseLargeStream({ channels: MAX_SOUND_CHANNELS, rate: MAX_SAMPLE_RATE })).not.toThrow()
  })

  test("refuse one channel more, and one sample a second more", () => {
    expect(thrownBy(() => refuseLargeStream({ channels: 9, rate: 8000 }))).toMatchObject(channels)
    expect(thrownBy(() => refuseLargeStream({ channels: 2, rate: 192_001 }))).toMatchObject(rate)
  })

  test("look at the channels first", () => {
    expect(thrownBy(() => refuseLargeStream({ channels: 9, rate: 192_001 }))).toMatchObject(channels)
  })
})

describe("the limit of a sample's magnitude", () => {
  test("is the largest that 32-bit floating point holds", () => {
    expect(MAX_SAMPLE_MAGNITUDE).toBe(new Float32Array(new Uint32Array([0x7f7f_ffff]).buffer)[0]!)
  })

  test("is refused with the frame and the channel the sample stands at", () => {
    expect(thrownBy(() => refuseLargeSample(3, 1))).toMatchObject({
      code: "invalid_argument",
      message:
        "The sound has a sample of more than 3.4e38 times full scale, the most a read holds, at frame 3 of channel 1.",
      details: { limit_magnitude: MAX_SAMPLE_MAGNITUDE },
    })
  })
})

describe("the limit of a sound's samples", () => {
  test("lets a sound at it pass, and refuses one sample more", () => {
    expect(() => refuseLongSound(MAX_SOUND_SAMPLES)).not.toThrow()
    expect(thrownBy(() => refuseLongSound(2_000_000_001))).toMatchObject(length)
  })
})

describe("the limit of a written sound's samples", () => {
  test("lets a sound at it pass, and refuses one sample more", () => {
    expect(() => refuseLongWritten(MAX_WRITTEN_SAMPLES)).not.toThrow()
    expect(thrownBy(() => refuseLongWritten(400_000_001))).toMatchObject(written)
  })
})
