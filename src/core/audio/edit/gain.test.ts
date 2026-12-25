import { describe, expect, test } from "bun:test"
import { MAX_SAMPLE_MAGNITUDE } from "../../samples/limits"
import { magnitudeOf } from "../level"
import { soundOf, thrownBy } from "./edit.testing"
import { gained } from "./gain"

/** Samples of both signs, both zeroes and full scale. */
const VALUES = [0, -0, 0.5, -0.25, 1, -1, 0.1]

describe("a gain", () => {
  test("of 0 changes nothing", () => {
    const samples = Array.from(gained(soundOf(1, VALUES), 0).samples)
    expect(samples.filter((sample, at) => !Object.is(sample, VALUES[at]))).toEqual([])
  })

  test.each<[number, number]>([
    [20, 10],
    [-20, magnitudeOf(-20)],
    [6, magnitudeOf(6)],
  ])("of %i multiplies every sample by %d", (decibels, factor) => {
    expect(Array.from(gained(soundOf(1, VALUES), decibels).samples)).toEqual(VALUES.map((value) => value * factor))
  })

  test.each<[string, number[], number, number]>([
    ["a sample of the second channel", [0.5, 0.5, 0.5, 1e38], 1, 1],
    ["a sample of a later frame", [0, 0, 0, 0, 1e38, 0], 2, 0],
    ["a sample of the first frame", [0, 1e38, 0, 0], 0, 1],
    ["a negative sample", [-1e38, 0], 0, 0],
  ])("that brings %s past what a sound holds is refused, naming where it stands", (_, samples, frame, channel) => {
    expect(thrownBy(() => gained(soundOf(2, samples), 20))).toMatchObject({
      code: "invalid_argument",
      message:
        "The operation gives a sample of more than 3.4e38 times full scale, the most a sound holds, " +
        `at frame ${frame} of channel ${channel}.`,
      details: { limit_magnitude: MAX_SAMPLE_MAGNITUDE },
    })
  })

  test("of 0 takes a sample of the most a sound holds", () => {
    const sound = soundOf(1, [MAX_SAMPLE_MAGNITUDE, -MAX_SAMPLE_MAGNITUDE])
    expect(Array.from(gained(sound, 0).samples)).toEqual([MAX_SAMPLE_MAGNITUDE, -MAX_SAMPLE_MAGNITUDE])
  })

  test("keeps the rate, the channels and the names", () => {
    const sound = { ...soundOf(2, [1, 2, 3, 4], ["FL", "FR"]), rate: 44_100 }
    expect(gained(sound, 6)).toMatchObject({ rate: 44_100, channels: 2, names: ["FL", "FR"] })
  })

  test("gives back the sound it was handed", () => {
    const sound = soundOf(1, VALUES)
    expect(gained(sound, 6)).toBe(sound)
  })
})
