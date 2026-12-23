import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { makePlace, type Place } from "../programs/programs.testing"
import { putFlac, putFixture, putWav, read, refusal } from "./read.testing"

let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => place.remove())

describe("the thresholds of a call in a result", () => {
  // The fixture's loudness is -9.02, its true peak -6.01 and its sample peak -6.02.
  test("are met and not met against the numbers of the result", async () => {
    const path = putFixture(place, "tone.wav")
    const result = await read(place, {
      path,
      max_sample_peak: -6.02,
      max_true_peak: -6.02,
      target_loudness: -9,
      loudness_tolerance: 0.02,
    })
    expect(result.thresholds).toEqual([
      { name: "target_loudness", given: -9, tolerance: 0.02, measured: -9.02, met: true },
      { name: "max_true_peak", given: -6.02, measured: -6.01, met: false },
      { name: "max_sample_peak", given: -6.02, measured: -6.02, met: true },
    ])
  })

  test("are answered with why, and no met, where the sound is too short for a loudness", async () => {
    const result = await read(place, { path: putWav(place, [0.5, -0.5]), target_loudness: -16 })
    expect(result.thresholds).toStrictEqual([
      {
        name: "target_loudness",
        given: -16,
        tolerance: 0,
        absent: { measured: "The sound holds 2 samples, fewer than one block of 400 milliseconds." },
      },
    ])
  })

  test("are answered with why where the sound is silent", async () => {
    const result = await read(place, { path: putWav(place, [0, 0]), max_true_peak: -1, max_sample_peak: -1 })
    const absent = { measured: "A magnitude of 0 has no level." }
    expect(result.thresholds).toStrictEqual([
      { name: "max_true_peak", given: -1, absent },
      { name: "max_sample_peak", given: -1, absent },
    ])
  })

  test("are answered that the samples were not read, where they were not", async () => {
    const result = await read(place, { path: putFlac(place), max_true_peak: -1, target_loudness: -16 })
    const absent = { measured: "The samples were not read." }
    expect(result.thresholds).toStrictEqual([
      { name: "target_loudness", given: -16, tolerance: 0, absent },
      { name: "max_true_peak", given: -1, absent },
    ])
  })

  test("take a tolerance only beside a target", async () => {
    const path = putFixture(place, "tone.wav")
    expect(await refusal(place, { path, loudness_tolerance: 1 })).toMatchObject({
      code: "invalid_argument",
      message: "loudness_tolerance is the tolerance of target_loudness, and the call gives no target_loudness.",
    })
  })
})
