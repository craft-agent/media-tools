import { describe, expect, test } from "bun:test"
import { MAX_SAMPLE_MAGNITUDE, MAX_WRITTEN_SAMPLES } from "../../samples/limits"
import { failureOf, fullSound, soundOf } from "./edit.testing"
import { rowsOf } from "./kernel"
import { pitched, rated } from "./resample"
import type { Sound } from "./sound"

/** What `change` fails with in a runtime that gives no memory for a `Float64Array` while it is first run. */
function failureWithoutRoom(change: () => Promise<Sound>): Promise<unknown> {
  const real = globalThis.Float64Array
  globalThis.Float64Array = class {
    constructor() {
      throw new RangeError("Out of memory")
    }
  } as unknown as Float64ArrayConstructor
  try {
    return failureOf(change())
  } finally {
    globalThis.Float64Array = real
  }
}

/** 1,100 frames of two channels at 1 sample a second: brought to 192,000, only its two channels make it too long. */
const TWO_CHANNELS = { ...soundOf(2, new Float64Array(2_200)), rate: 1 }

describe("a resampling that is refused", () => {
  test("is a rate that goes down by more than the factor of 256", async () => {
    const sound = { ...soundOf(1, [0.5]), rate: 192_000 }
    expect(await failureOf(rated(sound, 700))).toMatchObject({
      code: "invalid_argument",
      message:
        "The rate goes from 192,000 to 700 samples a second, down by more than the factor of 256 a change of rate goes by.",
      details: { sample_rate: [192_000, 700], limit_factor: 256 },
    })
    expect((await rated(sound, 750)).samples).toHaveLength(1)
  })

  test.each<[said: string, change: () => Promise<Sound>]>([
    ["a rate", () => rated(fullSound(), 96_000)],
    ["a pitch", () => pitched(fullSound(), -12)],
    ["its samples over every channel", () => rated(TWO_CHANNELS, 192_000)],
  ])("is a sound too long to write, before any array is made: %s", async (_, change) => {
    // Rows of another stretch are kept, so those the call would take are still to be made.
    rowsOf(3)
    expect(await failureWithoutRoom(change)).toMatchObject({
      code: "invalid_argument",
      details: { limit_samples: MAX_WRITTEN_SAMPLES },
    })
  })

  test("is a sample made past the magnitude a sound holds, at its frame and channel", async () => {
    // The second channel alone holds the large samples, from its frame 100 on: new frame 201 is the first past them.
    const samples = Array.from({ length: 400 }, (_, index) => {
      return index % 2 === 1 && index >= 200 ? MAX_SAMPLE_MAGNITUDE : 0
    })
    expect(await failureOf(rated(soundOf(2, samples), 96_000))).toMatchObject({
      code: "invalid_argument",
      message:
        "The operation gives a sample of more than 3.4e38 times full scale, the most a sound holds, at frame 201 of channel 1.",
      details: { limit_magnitude: MAX_SAMPLE_MAGNITUDE },
    })
  })

  test("is a pitch moved past 96 semitones, which is a tool's mistake", async () => {
    expect((await pitched(soundOf(1, [0.5]), 96)).samples).toHaveLength(1)
    expect(await failureOf(pitched(soundOf(1, [0.5]), 97))).toMatchObject({
      code: "internal_error",
      message: "A change of pitch is by 96 semitones at most.",
    })
  })
})
