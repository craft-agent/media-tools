import { describe, expect, test } from "bun:test"
import { SQUARE, failureOf, soundOf } from "./edit.testing"
import { leveled } from "./level"
import type { Sound } from "./sound"

describe("a gain that no gain takes", () => {
  test("is refused, and the samples stay as they were", async () => {
    const sound = soundOf(1, [1e-310, 0])
    expect(await failureOf(leveled(sound, { measure: "peak", target: -1 }))).toMatchObject({
      code: "invalid_argument",
      message: "The level takes a gain of 6199 dB, and a gain is from -200 to 200 dB.",
      details: { measure: "peak", measure_before: -6200, decibels: 6199 },
    })
    expect([...sound.samples]).toEqual([1e-310, 0])
  })
})

describe("a ceiling that would leave a sound no loudness", () => {
  test("is refused, and the samples stay as they were", async () => {
    // A square wave some 60 dB under full scale with one sample near it: a ceiling far under that sample's true peak
    // takes every block under the gate.
    const samples = SQUARE.map((sample, index) => (index === 30_000 ? 0.9 : sample / 250))
    const ceiling = -40
    const { decibels } = await leveled(soundOf(1, samples), { measure: "true_peak", target: ceiling })
    const sound = soundOf(1, samples)
    expect(await failureOf(leveled(sound, { measure: "loudness", target: -20, ceiling }))).toMatchObject({
      code: "invalid_argument",
      message: `A gain of ${decibels} dB, all that \`max_true_peak\` allows, would leave the sound no integrated loudness: None of the sound's 12 blocks is above the gate at -70 LUFS.`,
      details: { measure: "loudness", reason: "under_the_gate", decibels },
    })
    expect(sound.samples).toEqual(Float64Array.from(samples))
  })
})

describe("a gain that would make a sample past what a sound holds", () => {
  test.each([1e36, -1e36])("is refused for a sample of %d, and every sample stays as it was", async (past) => {
    // A quiet tone in five named channels, and in the one of low frequencies, which the loudness leaves out, one
    // sample that the gain takes past the bound, in the second piece.
    const samples = new Float64Array(6 * 300_000)
    for (let index = 0; index < samples.length; index++) {
      if (index % 6 !== 3) samples[index] = SQUARE[Math.floor(index / 6) % SQUARE.length]! / 100
    }
    samples[6 * 280_000 + 3] = past
    const sound = soundOf(6, samples, ["FL", "FR", "FC", "LFE", "BL", "BR"])
    expect(await failureOf(leveled(sound, { measure: "loudness", target: 20 }))).toMatchObject({
      code: "invalid_argument",
      message:
        "The operation gives a sample of more than 3.4e38 times full scale, the most a sound holds, at frame 280000 of channel 3.",
    })
    expect(Buffer.from(sound.samples.buffer).equals(Buffer.from(samples.buffer))).toBe(true)
  })
})

describe("a sound that has no such measure", () => {
  const SILENT = "The sound is silent, so it has no peak a gain could bring to a level."
  const NONE = "The sound has no integrated loudness a gain could bring to a level: "

  test.each(["peak", "true_peak"] as const)("is refused for its %s where it is silent", async (measure) => {
    const sound = soundOf(1, [0, 0, 0])
    expect(await failureOf(leveled(sound, { measure, target: -1 }))).toMatchObject({
      code: "invalid_argument",
      message: SILENT,
      details: { measure },
    })
    expect([...sound.samples]).toEqual([0, 0, 0])
  })

  test.each<[said: string, sound: Sound, reason: string, detail: string]>([
    [
      "shorter than a block",
      soundOf(1, SQUARE.slice(0, 100)),
      "too_short",
      "The sound holds 100 samples, fewer than one block of 400 milliseconds.",
    ],
    [
      "of channels nothing names",
      soundOf(6, SQUARE),
      "unknown_layout",
      "The stream has 6 channels and names no layout the package knows, so which of them is a surround, and which carries low frequencies alone, is not known.",
    ],
    [
      "of a rate under the K-weighting's",
      { ...soundOf(1, SQUARE), rate: 3000 },
      "low_rate",
      "The stream has 3,000 samples a second, and the K-weighting is given from 3,364 on: under that, half the rate is under the frequency its shelf turns at.",
    ],
    [
      "silent",
      soundOf(1, new Float64Array(48_000)),
      "under_the_gate",
      "None of the sound's 7 blocks is above the gate at -70 LUFS.",
    ],
  ])("is refused for its loudness where it is %s", async (_, sound, reason, detail) => {
    const before = sound.samples.slice()
    expect(await failureOf(leveled(sound, { measure: "loudness", target: -16, ceiling: -1 }))).toMatchObject({
      code: "invalid_argument",
      message: `${NONE}${detail}`,
      details: { measure: "loudness", reason },
    })
    expect(sound.samples).toEqual(before)
  })
})
