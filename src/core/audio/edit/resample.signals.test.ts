import { describe, expect, test } from "bun:test"
import { soundOf } from "./edit.testing"
import { rowsOf } from "./kernel"
import { pitched, rated, stepOfSemitones } from "./resample"
import type { Sound } from "./sound"

/**
 * The samples of a sound of one channel away from its ends: `2 * taps` of them are left out at each, for a
 * resampling by `step`. There is at least one.
 */
function middleOf({ samples }: Sound, step: number): Float64Array {
  const { taps } = rowsOf(Math.max(1, step))
  const middle = samples.subarray(2 * taps, samples.length - 2 * taps)
  expect(middle.length).toBeGreaterThan(0)
  return middle
}

describe("a constant sound", () => {
  const constant = (rate: number) => ({ ...soundOf(1, new Float64Array(12_000).fill(0.5)), rate })

  // The farthest from 0.5 is 7.9e-7.
  test.each<[said: string, change: () => Promise<Sound>, step: number]>([
    ["44,100 to 48,000", () => rated(constant(44_100), 48_000), 44_100 / 48_000],
    ["48,000 to 44,100", () => rated(constant(48_000), 44_100), 48_000 / 44_100],
    ["48,000 to 8,000", () => rated(constant(48_000), 8_000), 6],
    ["a pitch of 7", () => pitched(constant(48_000), 7), stepOfSemitones(7)],
    ["a pitch of -5", () => pitched(constant(48_000), -5), stepOfSemitones(-5)],
  ])("keeps its level away from its ends: %s", async (_, change, step) => {
    const far = middleOf(await change(), step).reduce((most, sample) => Math.max(most, Math.abs(sample - 0.5)), 0)
    expect(far).toBeLessThan(1e-5)
  })
})

describe("a tone brought to 44,100", () => {
  /** A quarter of a second of a tone at half of full scale. */
  const tone = (hertz: number, rate: number) => ({
    ...soundOf(
      1,
      Array.from({ length: rate / 4 }, (_, n) => 0.5 * Math.sin((2 * Math.PI * hertz * n) / rate)),
    ),
    rate,
  })

  test("is the same tone under half the new rate", async () => {
    const made = await rated(tone(1_000, 48_000), 44_100)
    const middle = middleOf(made, 48_000 / 44_100)
    const first = (made.samples.length - middle.length) / 2
    const apart = middle.map((sample, n) => {
      return Math.abs(sample - 0.5 * Math.sin((2 * Math.PI * 1_000 * (first + n)) / 44_100))
    })
    expect(Math.max(...apart)).toBeLessThan(1e-4)
  })

  test("is filtered out over half the new rate", async () => {
    const made = await rated(tone(30_000, 96_000), 44_100)
    expect(Math.max(...middleOf(made, 96_000 / 44_100).map(Math.abs))).toBeLessThan(1e-5)
  })
})

describe("the channels of a sound", () => {
  const FACTORS = [1, -1, 0.5]
  const sound = () =>
    soundOf(
      3,
      Array.from({ length: 3 * 500 }, (_, index) => {
        const pattern = (((Math.floor(index / 3) * 37) % 101) - 50.5) / 101
        return pattern * FACTORS[index % 3]!
      }),
    )

  test.each<[said: string, change: () => Promise<Sound>]>([
    ["a rate", () => rated(sound(), 44_100)],
    ["a pitch", () => pitched(sound(), -3.5)],
  ])("are filtered alike, bit for bit: %s", async (_, change) => {
    const { samples } = await change()
    const unlike = samples.filter(
      (sample, index) => !Object.is(sample, samples[index - (index % 3)]! * FACTORS[index % 3]!),
    )
    expect([...unlike]).toEqual([])
  })
})
