import { describe, expect, test } from "bun:test"
import { MAX_SAMPLE_MAGNITUDE } from "../../samples/limits"
import { soundOf, thrownBy } from "./edit.testing"
import { channelCount, framesOf, meanSquareOf, refuseLargeMade } from "./sound"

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
