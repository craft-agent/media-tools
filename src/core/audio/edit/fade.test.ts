import { describe, expect, test } from "bun:test"
import { ToolError } from "../../errors"
import { type Curve, CURVES, fadeIn } from "./curves"
import { soundOf, thrownBy } from "./edit.testing"
import { type Fade, faded } from "./fade"

/** The samples of a sound of these values once faded. */
const samplesOf = (values: number[], fade: Fade, channels = 1): number[] =>
  Array.from(faded(soundOf(channels, values), fade).samples)

/** The frames of a sound of two channels in the opposite order. */
const reversed = (values: number[]): number[] =>
  values.map((_, index) => values[values.length - 2 - index + 2 * (index % 2)]!)

/** The {@link ToolError} a call throws; fails where it throws another error or nothing. */
function toolErrorOf(run: () => unknown): ToolError {
  const error = thrownBy(run)
  if (error instanceof ToolError) return error
  throw error ?? new Error("nothing was thrown")
}

describe("a fade", () => {
  const ones = [1, 1, 1, 1, 1, 1]

  test("in along linear takes each sample at its center", () => {
    expect(samplesOf(ones, { direction: "in", frames: 4, curve: "linear" })).toEqual([0.125, 0.375, 0.625, 0.875, 1, 1])
  })

  test("out is over the last samples", () => {
    expect(samplesOf(ones, { direction: "out", frames: 4, curve: "linear" })).toEqual([
      1, 1, 0.875, 0.625, 0.375, 0.125,
    ])
  })

  test("takes one factor a frame for each of its channels", () => {
    expect(samplesOf([1, -1, 1, -1], { direction: "in", frames: 2, curve: "linear" }, 2)).toEqual([
      0.25, -0.25, 0.75, -0.75,
    ])
  })

  test("can be as long as the sound", () => {
    expect(samplesOf([1, 1], { direction: "in", frames: 2, curve: "linear" })).toEqual([0.25, 0.75])
    expect(samplesOf([1, 1], { direction: "out", frames: 2, curve: "linear" })).toEqual([0.75, 0.25])
  })

  test.each(["quarter_sine", "half_cosine"] as const)("runs along %s", (curve) => {
    const values = [0.5, -0.25, 0.75, 1, -1]
    const factors = [0, 1, 2].map((i) => fadeIn(curve, i, 3))
    expect(samplesOf(values, { direction: "in", frames: 3, curve })).toEqual([
      0.5 * factors[0]!,
      -0.25 * factors[1]!,
      0.75 * factors[2]!,
      1,
      -1,
    ])
    expect(samplesOf(values, { direction: "out", frames: 3, curve })).toEqual([
      0.5,
      -0.25,
      0.75 * factors[2]!,
      1 * factors[1]!,
      -1 * factors[0]!,
    ])
  })

  test.each([...CURVES])("out along %s is the fade in of the reversed sound, reversed", (curve) => {
    const values = Array.from({ length: 14 }, (_, at) => (at % 2 === 0 ? 1 : -1) * ((at + 1) / 17))
    const out = samplesOf(values, { direction: "out", frames: 5, curve }, 2)
    const mirrored = reversed(samplesOf(reversed(values), { direction: "in", frames: 5, curve }, 2))
    expect(out.filter((value, at) => !Object.is(value, mirrored[at]))).toEqual([])
    expect(out).toHaveLength(mirrored.length)
  })

  test("gives back the sound it was handed", () => {
    const sound = soundOf(1, ones)
    expect(faded(sound, { direction: "in", frames: 4, curve: "linear" })).toBe(sound)
  })

  test.each([1.5, -1, Number.NaN])("of %d frames is no length", (frames) => {
    const error = toolErrorOf(() => faded(soundOf(1, ones), { direction: "in", frames, curve: "linear" }))
    expect(error.code).toBe("internal_error")
    expect(error.message).toBe("A length in a sound is a whole number of samples.")
  })

  test("of no sample is refused", () => {
    const error = toolErrorOf(() => faded(soundOf(1, ones), { direction: "in", frames: 0, curve: "linear" }))
    expect(error.code).toBe("invalid_argument")
    expect(error.message).toBe("The fade holds no sample: a fade takes at least one.")
  })

  test("one frame longer than the sound is refused, and one as long as it is not", () => {
    const fade: Fade = { direction: "in", frames: 7, curve: "linear" }
    expect(toolErrorOf(() => faded(soundOf(1, ones), fade)).code).toBe("invalid_argument")
    expect(thrownBy(() => faded(soundOf(1, ones), { ...fade, frames: 6 }))).toBeUndefined()
  })

  test.each<[string, Fade, string]>([
    ["direction", { direction: "up" as "in", frames: 4, curve: "linear" }, "A fade runs in or out."],
    [
      "curve",
      { direction: "in", frames: 4, curve: "cubic" as Curve },
      "A fade runs along one of the curves the conventions list.",
    ],
  ])("of an unknown %s changes nothing", (_, fade, message) => {
    const sound = soundOf(1, ones)
    const error = toolErrorOf(() => faded(sound, fade))
    expect(error.code).toBe("internal_error")
    expect(error.message).toBe(message)
    expect(Array.from(sound.samples)).toEqual(ones)
  })

  test("keeps the rate, the channels and the names", () => {
    const sound = { ...soundOf(2, [1, 2, 3, 4], ["FL", "FR"]), rate: 44_100 }
    const result = faded(sound, { direction: "out", frames: 2, curve: "linear" })
    expect(result).toMatchObject({ rate: 44_100, channels: 2, names: ["FL", "FR"] })
  })

  test("longer than the sound is refused, naming the sound's length", () => {
    const sound = soundOf(
      2,
      Array.from({ length: 1600 }, () => 1),
    )
    const error = toolErrorOf(() => faded(sound, { direction: "out", frames: 1000, curve: "linear" }))
    expect(error.code).toBe("invalid_argument")
    expect(error.message).toBe("The fade takes 1,000 samples and the sound has 800.")
    expect(error.details).toEqual({ frames: 800 })
    expect(sound.samples.every((sample) => sample === 1)).toBe(true)
  })
})
