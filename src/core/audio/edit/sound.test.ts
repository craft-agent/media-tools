import { describe, expect, test } from "bun:test"
import { MAX_SAMPLE_MAGNITUDE } from "../../samples/limits"
import { soundOf, thrownBy } from "./edit.testing"
import { channelCount, framesOf, meanSquareOf, refuseLargeMade, roomFor } from "./sound"

/** What asking for room for `samples` throws in a runtime whose arrays throw `error`. */
function thrownWithout(error: Error, samples: number): unknown {
  const real = globalThis.Float64Array
  globalThis.Float64Array = class {
    constructor() {
      throw error
    }
  } as unknown as Float64ArrayConstructor
  try {
    return thrownBy(() => roomFor(samples))
  } finally {
    globalThis.Float64Array = real
  }
}

describe("the room for a sound", () => {
  test("is so many samples of 0", () => {
    expect(roomFor(3)).toEqual(Float64Array.of(0, 0, 0))
    expect(roomFor(0)).toHaveLength(0)
  })

  test.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("is of no %p samples", (samples) => {
    expect(thrownBy(() => roomFor(samples))).toMatchObject({
      code: "internal_error",
      message: "A sound holds a whole number of samples.",
    })
  })

  test("that the runtime gives no memory for fails the call, saying how many samples and bytes", () => {
    const cause = new RangeError("Out of memory")
    expect(thrownWithout(cause, 1_000_000)).toMatchObject({
      code: "upstream_error",
      message: "The runtime gave no memory for 1,000,000 samples at once, which take 8,000,000 bytes.",
      details: { samples: 1_000_000, bytes: 8_000_000 },
      cause,
    })
  })

  test("throws as it is what says nothing of memory", () => {
    const error = new TypeError("Something else.")
    expect(thrownWithout(error, 1)).toBe(error)
  })
})

describe("a sound", () => {
  test("holds as many frames as its samples have channels to fill", () => {
    expect(framesOf(soundOf(2, [1, 2, 3, 4, 5, 6]))).toBe(3)
  })

  test.each([
    [[1, -1, 0.5, 0], 0.5625],
    [[], 0],
    [[3, 4], 12.5],
  ])("of %p has the mean square %p", (samples, expected) => {
    expect(meanSquareOf(soundOf(1, samples))).toBe(expected)
  })

  test("adds the squares of its mean square in the order the samples stand in", () => {
    expect(meanSquareOf(soundOf(1, [1, 1e-8, 1e-8]))).toBe((1 * 1 + 1e-8 * 1e-8 + 1e-8 * 1e-8) / 3)
  })

  test("that is a part of some samples has the mean square of the part alone", () => {
    const samples = Float64Array.of(9, 3, 4, 9).subarray(1, 3)
    expect(meanSquareOf({ rate: 48_000, channels: 1, samples })).toBe(12.5)
  })

  test("refuses a sample an operation made past the magnitude it holds, naming where it would stand", () => {
    expect(thrownBy(() => refuseLargeMade(2, 1))).toMatchObject({
      code: "invalid_argument",
      message:
        "The operation gives a sample of more than 3.4e38 times full scale, the most a sound holds, " +
        "at frame 2 of channel 1.",
      details: { limit_magnitude: MAX_SAMPLE_MAGNITUDE },
    })
  })

  test("has its number of channels written in words", () => {
    expect(channelCount(1)).toBe("1 channel")
    expect(channelCount(2)).toBe("2 channels")
    expect(channelCount(6)).toBe("6 channels")
  })
})
