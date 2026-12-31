import { describe, expect, test } from "bun:test"
import { soundOf } from "./edit.testing"
import { kernelAt, rowsOf } from "./kernel"
import { pitched, rated, stepOfSemitones } from "./resample"
import type { Sound } from "./sound"

/** A sound of one channel at a rate, of so many frames that are not 0. */
const at = (rate: number, frames: number) => ({ ...soundOf(1, new Float64Array(frames).fill(0.25)), rate })

/** A frame of 1 at frame `place` of 200 among zeros. */
const impulse = (place: number) =>
  soundOf(
    1,
    Array.from({ length: 200 }, (_, index) => (index === place ? 1 : 0)),
  )

describe("a change that is none", () => {
  test.each([
    ["the same rate", (sound: Sound) => rated(sound, 48_000)],
    ["a pitch moved by 0", (sound: Sound) => pitched(sound, 0)],
  ])("gives the sound itself: %s", async (_, change) => {
    const sound = at(48_000, 4)
    const { samples } = sound
    const made = await change(sound)
    expect(made).toBe(sound)
    expect(made.samples).toBe(samples)
    expect([...samples]).toEqual([0.25, 0.25, 0.25, 0.25])
  })
})

describe("the samples a resampling makes", () => {
  test.each([
    [48_000, 44_100, 480, 441],
    [48_000, 44_100, 481, 442],
    [44_100, 48_000, 441, 480],
    [48_000, 96_000, 1, 2],
    [48_000, 44_100, 1, 1],
    // The quotient by the step, 21 over 1.4, comes out a last digit over 15.
    [7, 5, 21, 15],
  ])("from %d to %d a second of %d frames are %d", async (from, to, frames, count) => {
    const made = await rated(at(from, frames), to)
    expect(made.rate).toBe(to)
    expect(made.samples).toHaveLength(count)
  })

  test.each([
    [12, 51],
    [-12, 202],
  ])("of 101 frames at a pitch of %d are %d, at the rate it had", async (semitones, count) => {
    const made = await pitched(at(48_000, 101), semitones)
    expect(made.rate).toBe(48_000)
    expect(made.samples).toHaveLength(count)
  })

  test("of a single sample at twice the rate are the kernel at it and half a sample from it", async () => {
    const made = await rated(impulse(100), 96_000)
    const { taps, phases, rows } = rowsOf(1)
    const place = 0.5 * phases
    const p = Math.floor(place)
    const entry = 100 - (100 - taps + 1)
    const one = rows[p * 2 * taps + entry]!
    const other = rows[(p + 1) * 2 * taps + entry]!
    expect(made.samples[200]).toBe(kernelAt(0))
    expect(made.samples[201]).toBe(one + (place - p) * (other - one))
  })

  test("of a single sample at half the rate are half the kernel at it", async () => {
    const made = await rated(impulse(100), 24_000)
    expect(made.samples[50]).toBe(kernelAt(0) / 2)
  })

  test.each([
    ["a rate", (sound: Sound) => rated(sound, 44_100), 44_100],
    ["a pitch", (sound: Sound) => pitched(sound, 7), 48_000],
  ])("of %s keep the channels and their names, and leave the sound handed in as it was", async (_, change, rate) => {
    const sound = soundOf(2, [0.5, -0.5, 0.25, -0.25], ["FL", "FR"])
    const made = await change(sound)
    expect(made).toMatchObject({ rate, channels: 2, names: ["FL", "FR"] })
    expect([...sound.samples]).toEqual([0.5, -0.5, 0.25, -0.25])
    expect(sound.rate).toBe(48_000)
    expect(made.samples.buffer).not.toBe(sound.samples.buffer)
  })
})

describe("the step of a change of pitch", () => {
  test.each([
    [12, 2],
    [24, 4],
    [-12, 0.5],
    [-24, 0.25],
    [0, 1],
    [96, 256],
    [-96, 1 / 256],
    // These three change with a last digit of the logarithm of 2, and with another order of its product and quotient.
    [-1, 0.9438743126816935],
    [11, 1.887748625363387],
    [-0.5, 0.971531941153606],
  ])("of %d semitones is exactly %d", (semitones, step) => {
    expect(stepOfSemitones(semitones)).toBe(step)
  })

  // The bits it gives are 3ff0f38f92d97963, which a number writes as 1.0594630943592953.
  test("of 1 semitone is the twelfth root of 2", () => {
    expect(stepOfSemitones(1)).toBe(1.0594630943592953)
  })

  test("of an octave more or less is twice or half as much, exactly", () => {
    expect(stepOfSemitones(13)).toBe(2 * stepOfSemitones(1))
    expect(stepOfSemitones(-11)).toBe(stepOfSemitones(1) / 2)
  })
})
