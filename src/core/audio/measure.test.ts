import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { contextOf, makePlace, type Place } from "../programs/programs.testing"
import { measureAudio } from "./measure"
import { putWav, read, refusal } from "./read.testing"

let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => place.remove())

describe("arguments that no file could make true", () => {
  test.each([
    [
      { loudness_tolerance: 1 },
      "loudness_tolerance is the tolerance of target_loudness, and the call gives no target_loudness.",
    ],
    [
      { start: 2, end: 1 },
      "The window's `end`, 1, is not after its `start`, 2: each is in seconds from the first sample.",
    ],
    [
      { start: 1.5, end: 1.5 },
      "The window's `end`, 1.5, is not after its `start`, 1.5: each is in seconds from the first sample.",
    ],
  ])("are refused before anything is opened: %p", async (args, message) => {
    expect(await refusal(place, { path: "no-such-file.wav", ...args })).toMatchObject({
      code: "invalid_argument",
      message,
    })
  })
})

describe("a WAV the package reads", () => {
  test("has its one sound stream at 0, and no other", async () => {
    const path = putWav(place, [0.5, -0.5])
    expect((await read(place, { path, stream: 0 })).stream?.index).toBe(0)
    expect(await refusal(place, { path, stream: 1 })).toMatchObject({
      code: "invalid_argument",
      message: "Stream 1 of the file is no sound stream: its one sound stream is at 0.",
      details: { streams: [0] },
    })
  })

  test("refuses a window that holds no sample at its rate", async () => {
    const path = putWav(place, [0.5, -0.5])
    expect(await refusal(place, { path, start: 1, end: 1.00001 })).toMatchObject({
      code: "invalid_argument",
      message:
        "The window holds no sample: at 8,000 samples a second it starts at sample 8,000 and ends before sample 8,000.",
    })
  })

  test("is measured within a time the caller of the flow gives", async () => {
    const path = putWav(place, [0.5, -0.5])
    const result = await measureAudio({ method: "measure", path }, contextOf(place), 60_000)
    expect(result.samples?.measured).toBe(2)
  })
})
