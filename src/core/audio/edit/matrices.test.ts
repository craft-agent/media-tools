import { describe, expect, test } from "bun:test"
import { MAX_SAMPLE_MAGNITUDE, MAX_WRITTEN_SAMPLES } from "../../samples/limits"
import type { ChannelName } from "../layouts"
import { fullSound, soundOf, thrownBy } from "./edit.testing"
import { matrixed, type Matrix } from "./matrices"
import type { Sound } from "./sound"

/** What `use` throws in a runtime that gives no memory for a `Float64Array`. */
function thrownWithoutRoom(use: () => unknown): unknown {
  const real = globalThis.Float64Array
  globalThis.Float64Array = class {
    constructor() {
      throw new RangeError("Out of memory")
    }
  } as unknown as Float64ArrayConstructor
  try {
    return thrownBy(use)
  } finally {
    globalThis.Float64Array = real
  }
}

/** Checks that each sample is the very number expected. */
function expectSamples(sound: Sound, expected: number[]): void {
  expect(sound.samples).toHaveLength(expected.length)
  expected.forEach((sample, index) => expect(Object.is(sound.samples[index], sample)).toBe(true))
}

describe("mean and copy", () => {
  test("mean makes the centre of two channels", () => {
    const result = matrixed(soundOf(2, [0.5, 0.25, -1, 1]), "mean")
    expectSamples(result, [0.375, 0])
    expect(result).toMatchObject({ rate: 48_000, channels: 1, names: ["FC"] })
  })

  test("mean takes two channels whatever they are named", () => {
    expectSamples(matrixed(soundOf(2, [0.5, 0.25], ["BL", "BR"]), "mean"), [0.375])
  })

  test("copy makes a left and a right of one channel", () => {
    const result = matrixed(soundOf(1, [0.5, -0.25]), "copy")
    expectSamples(result, [0.5, 0.5, -0.25, -0.25])
    expect(result).toMatchObject({ rate: 48_000, channels: 2, names: ["FL", "FR"] })
  })
})

describe("the matrices of BS.775", () => {
  const stereo = [0.1 + 0.7071 * 0.3 + 0.7071 * 0.4, 0.2 + 0.7071 * 0.3 + 0.7071 * 0.5]
  const mono = [0.7071 * 0.1 + 0.7071 * 0.2 + 0.3 + 0.5 * 0.4 + 0.5 * 0.5]

  const layouts: [ChannelName[], number[]][] = [
    [
      ["FL", "FR", "FC", "LFE", "BL", "BR"],
      [0.1, 0.2, 0.3, 0.9, 0.4, 0.5],
    ],
    [
      ["FL", "FR", "FC", "BL", "BR"],
      [0.1, 0.2, 0.3, 0.4, 0.5],
    ],
    [
      ["FL", "FR", "FC", "LFE", "SL", "SR"],
      [0.1, 0.2, 0.3, 0.9, 0.4, 0.5],
    ],
    [
      ["FC", "FL", "FR", "BL", "BR"],
      [0.3, 0.1, 0.2, 0.4, 0.5],
    ],
  ]

  test.each(layouts)("take the channels of %p by their names", (names, samples) => {
    const sound = soundOf(names.length, samples, names)
    const two = matrixed(sound, "bs775_stereo")
    expectSamples(two, stereo)
    expect(two).toMatchObject({ channels: 2, names: ["FL", "FR"] })
    const one = matrixed(sound, "bs775_mono")
    expectSamples(one, mono)
    expect(one).toMatchObject({ channels: 1, names: ["FC"] })
  })

  test("keep the order of the frames", () => {
    const sound = soundOf(5, [1, 0, 0, 0, 0, 0, 1, 0, 0, 0], ["FL", "FR", "FC", "BL", "BR"])
    expectSamples(matrixed(sound, "bs775_stereo"), [1, 0, 0, 1])
  })
})

/** What each refusal of a matrix of BS.775 says it takes. */
const surroundTakes =
  "a left, a right and a centre channel and one pair of surrounds, with or without a channel of low frequencies"

/** How each refusal of `bs775_stereo` begins, up to what the sound has. */
const stereoRefusal = `The matrix bs775_stereo makes two channels of ${surroundTakes}, and the sound has`

describe("a refusal", () => {
  const cases: [Matrix, number, ChannelName[] | undefined, string][] = [
    ["mean", 1, ["FC"], "The matrix mean makes one channel of two, and the sound has 1 channel: FC."],
    [
      "mean",
      6,
      ["FL", "FR", "FC", "LFE", "BL", "BR"],
      "The matrix mean makes one channel of two, and the sound has 6 channels: FL, FR, FC, LFE, BL, BR.",
    ],
    [
      "copy",
      2,
      undefined,
      "The matrix copy makes two channels of one, and the sound has 2 channels, which it does not name.",
    ],
    ["bs775_stereo", 2, ["FL", "FR"], `${stereoRefusal} 2 channels: FL, FR.`],
    ["bs775_stereo", 6, undefined, `${stereoRefusal} 6 channels, which it does not name.`],
    [
      "bs775_stereo",
      8,
      ["FL", "FR", "FC", "LFE", "BL", "BR", "SL", "SR"],
      `${stereoRefusal} 8 channels: FL, FR, FC, LFE, BL, BR, SL, SR.`,
    ],
    ["bs775_stereo", 6, ["FL", "FR", "FC", "BC", "SL", "SR"], `${stereoRefusal} 6 channels: FL, FR, FC, BC, SL, SR.`],
    ["bs775_stereo", 5, ["FL", "FL", "FC", "BL", "BR"], `${stereoRefusal} 5 channels: FL, FL, FC, BL, BR.`],
    [
      "bs775_mono",
      1,
      ["FC"],
      `The matrix bs775_mono makes one channel of ${surroundTakes}, and the sound has 1 channel: FC.`,
    ],
  ]

  test.each(cases)("of %s for %i channels names what the sound has", (matrix, channels, names, message) => {
    const sound = soundOf(channels, new Array<number>(channels).fill(0), names)
    const error = thrownBy(() => matrixed(sound, matrix))
    expect(error).toMatchObject({ code: "invalid_argument", message })
    expect((error as { details: unknown }).details).toEqual({ channels, ...(names && { channel_names: names }) })
  })

  test("meets a sum past the magnitude a sound holds", () => {
    const sound = soundOf(5, new Array<number>(5).fill(3e38), ["FL", "FR", "FC", "BL", "BR"])
    expect(thrownBy(() => matrixed(sound, "bs775_mono"))).toMatchObject({
      code: "invalid_argument",
      details: { limit_magnitude: MAX_SAMPLE_MAGNITUDE },
    })
  })

  test("meets a negative sum past the magnitude a sound holds", () => {
    const sound = soundOf(5, new Array<number>(5).fill(-3e38), ["FL", "FR", "FC", "BL", "BR"])
    expect(thrownBy(() => matrixed(sound, "bs775_mono"))).toMatchObject({
      code: "invalid_argument",
      details: { limit_magnitude: MAX_SAMPLE_MAGNITUDE },
    })
  })

  test.each([
    ["frame 2 of channel 0", [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3e38, 0, 0, 3e38, 0]],
    ["frame 0 of channel 1", [0, 3e38, 0, 0, 3e38, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  ])("names where in the result a sum passes: %s", (place, samples) => {
    const sound = soundOf(5, samples, ["FL", "FR", "FC", "BL", "BR"])
    expect(thrownBy(() => matrixed(sound, "bs775_stereo"))).toMatchObject({
      code: "invalid_argument",
      message:
        "The operation gives a sample of more than 3.4e38 times full scale, the most a sound holds, " + `at ${place}.`,
    })
  })

  test("is not met by a sum at the magnitude a sound holds", () => {
    const sound = soundOf(2, [MAX_SAMPLE_MAGNITUDE, MAX_SAMPLE_MAGNITUDE])
    expectSamples(matrixed(sound, "mean"), [MAX_SAMPLE_MAGNITUDE])
  })

  test("meets a result too long to write before anything is made", () => {
    expect(thrownBy(() => matrixed(fullSound(), "copy"))).toMatchObject({
      code: "invalid_argument",
      details: { limit_samples: MAX_WRITTEN_SAMPLES },
    })
  })

  test.each<[string, Sound]>([
    ["the channels a matrix takes", soundOf(5, [1, 2, 3, 4, 5], ["FL", "FR", "FC", "BL", "BR"])],
    ["channels no matrix of the name could take", soundOf(1, [1])],
  ])("meets a matrix that is none of the listed ones, for a sound of %s", (_, sound) => {
    expect(thrownBy(() => matrixed(sound, "swap" as Matrix))).toMatchObject({
      code: "internal_error",
      message: "A change of channels goes by one of the matrices the conventions list.",
    })
  })
})

describe("a change of channels", () => {
  test("takes the room for the result through `roomFor`", () => {
    const sound = soundOf(1, [1, 2, 3])
    expect(thrownWithoutRoom(() => matrixed(sound, "copy"))).toMatchObject({
      code: "upstream_error",
      details: { samples: 6, bytes: 48 },
    })
  })

  test.each<[Matrix, number, ChannelName[] | undefined]>([
    ["mean", 2, undefined],
    ["copy", 1, undefined],
    ["bs775_stereo", 5, ["FL", "FR", "FC", "BL", "BR"]],
    ["bs775_mono", 5, ["FL", "FR", "FC", "BL", "BR"]],
  ])("by %s keeps the rate", (matrix, channels, names) => {
    const sound = { ...soundOf(channels, new Array<number>(channels).fill(0), names), rate: 44_100 }
    expect(matrixed(sound, matrix).rate).toBe(44_100)
  })
})
