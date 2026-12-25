import { describe, expect, test } from "bun:test"
import { MAX_WRITTEN_SAMPLES } from "../../samples/limits"
import { fullSound, soundOf, thrownBy } from "./edit.testing"
import { appended, padded, ranged, reversed } from "./moves"
import type { Sound } from "./sound"

/** The refusal of a place or a length that is no whole number of 0 or more. */
const notWhole = { code: "internal_error", message: "A place and a length in a sound are whole numbers of samples." }

/** The refusal of a result too long to write. */
const tooLong = { code: "invalid_argument", details: { limit_samples: MAX_WRITTEN_SAMPLES } }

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

/** The failure of a call the runtime gave no room of so many samples. */
const noRoomFor = (samples: number) => ({ code: "upstream_error", details: { samples, bytes: samples * 8 } })

/** Sixty frames of one channel. */
const sixty = () =>
  soundOf(
    1,
    Array.from({ length: 60 }, (_, index) => index),
  )

describe("a range", () => {
  const stereo = () => soundOf(2, [1, 2, 3, 4, 5, 6, 7, 8])

  test("holds the frames from its start up to the one before its end", () => {
    expect([...ranged(stereo(), { start: 1, end: 3 }).samples]).toEqual([3, 4, 5, 6])
  })

  test("runs to the last frame where no end is given", () => {
    expect([...ranged(stereo(), { start: 2 }).samples]).toEqual([5, 6, 7, 8])
  })

  test("cuts an end past the last frame to it", () => {
    expect([...ranged(stereo(), { start: 3, end: 100 }).samples]).toEqual([7, 8])
  })

  test("can be the whole sound", () => {
    expect([...ranged(stereo(), { start: 0, end: 4 }).samples]).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })

  test("is a part of the samples handed in", () => {
    const sound = soundOf(3, [1, 2, 3, 4, 5, 6])
    const result = ranged(sound, { start: 1 })
    expect(result.samples.buffer).toBe(sound.samples.buffer)
    expect([...result.samples]).toEqual([4, 5, 6])
  })

  test("of a part of some samples counts from the part's first frame", () => {
    const part = ranged(stereo(), { start: 1 })
    expect([...ranged(part, { start: 1, end: 2 }).samples]).toEqual([5, 6])
  })

  test("is refused where it holds no sample", () => {
    expect(thrownBy(() => ranged(sixty(), { start: 40, end: 30 }))).toMatchObject({
      code: "invalid_argument",
      message: "The range holds no sample: it starts at sample 40 and ends before sample 30, and the sound has 60.",
      details: { frames: 60 },
    })
    expect(thrownBy(() => ranged(sixty(), { start: 70 }))).toMatchObject({
      code: "invalid_argument",
      message: "The range holds no sample: it starts at sample 70, and the sound has 60.",
      details: { frames: 60 },
    })
  })

  test.each([
    ["ends where it starts", { start: 30, end: 30 }, " and ends before sample 30"],
    ["starts after the last sample", { start: 60 }, ""],
    ["starts past the sound and ends further on", { start: 70, end: 90 }, " and ends before sample 90"],
  ])("is refused where it %s", (_, range, ends) => {
    expect(thrownBy(() => ranged(sixty(), range))).toMatchObject({
      code: "invalid_argument",
      message: `The range holds no sample: it starts at sample ${range.start}${ends}, and the sound has 60.`,
    })
  })

  test("takes whole numbers of 0 or more alone", () => {
    expect(thrownBy(() => ranged(sixty(), { start: 0.5 }))).toMatchObject(notWhole)
    expect(thrownBy(() => ranged(sixty(), { start: 0, end: -1 }))).toMatchObject(notWhole)
  })
})

describe("silence", () => {
  const stereo = () => soundOf(2, [1, 2, 3, 4], ["FL", "FR"])

  test.each([
    [{ before: 2, after: 0 }, [0, 0, 0, 0, 1, 2, 3, 4]],
    [{ before: 0, after: 1 }, [1, 2, 3, 4, 0, 0]],
    [{ before: 1, after: 2 }, [0, 0, 1, 2, 3, 4, 0, 0, 0, 0]],
  ])("is put around the sound: %o", (silence, expected) => {
    const result = padded(stereo(), silence)
    expect([...result.samples]).toEqual(expected)
    expect([...result.samples].filter((sample) => Object.is(sample, 0))).toHaveLength(expected.length - 4)
    expect(result).toMatchObject({ rate: 48_000, channels: 2, names: ["FL", "FR"] })
  })

  test("that is none gives the sound itself", () => {
    const sound = stereo()
    expect(padded(sound, { before: 0, after: 0 })).toBe(sound)
  })

  test("that makes a sound too long to write is refused before anything is made", () => {
    expect(thrownBy(() => padded(fullSound(), { before: 1, after: 0 }))).toMatchObject(tooLong)
  })

  test("takes the room for the sound through `roomFor`", () => {
    const sound = stereo()
    expect(thrownWithoutRoom(() => padded(sound, { before: 1, after: 1 }))).toMatchObject(noRoomFor(8))
  })

  test.each([
    { before: 0.5, after: 0 },
    { before: 0, after: -1 },
  ])("takes whole numbers of 0 or more alone: %o", (silence) => {
    expect(thrownBy(() => padded(stereo(), silence))).toMatchObject(notWhole)
  })
})

describe("a reversal", () => {
  test.each([
    [
      [1, 2, 3, 4, 5, 6],
      [5, 6, 3, 4, 1, 2],
    ],
    [
      [1, 2, 3, 4, 5, 6, 7, 8],
      [7, 8, 5, 6, 3, 4, 1, 2],
    ],
    [
      [1, 2],
      [1, 2],
    ],
  ])("puts the frames of %p in the opposite order", (samples, expected) => {
    const sound = soundOf(2, samples)
    const result = reversed(sound)
    expect(result).toBe(sound)
    expect([...result.samples]).toEqual(expected)
  })
})

describe("a joining", () => {
  test("puts the second sound after the first", () => {
    expect([...appended(soundOf(1, [1, 2]), soundOf(1, [3]), 0).samples]).toEqual([1, 2, 3])
  })

  test("puts a gap of silence between them", () => {
    expect([...appended(soundOf(1, [1, 2]), soundOf(1, [3]), 3).samples]).toEqual([1, 2, 0, 0, 0, 3])
  })

  test("keeps the names of the first", () => {
    const first = soundOf(2, [1, 2], ["FL", "FR"])
    expect(appended(first, soundOf(2, [3, 4], ["BL", "BR"]), 0).names).toEqual(["FL", "FR"])
    expect(appended(soundOf(2, [1, 2]), first, 0)).not.toHaveProperty("names")
  })

  test("is refused where the rates or the channels differ", () => {
    const first = soundOf(2, [1, 2])
    expect(thrownBy(() => appended(first, { ...soundOf(2, [3, 4]), rate: 44_100 }, 0))).toMatchObject({
      code: "invalid_argument",
      message:
        "The sound to append has 44,100 samples a second in 2 channels, and the one it follows 48,000 in 2: " +
        "nothing is resampled or mixed down that a call did not ask for.",
      details: { sample_rate: [48_000, 44_100], channels: [2, 2] },
    })
    expect(thrownBy(() => appended(first, soundOf(1, [3]), 0))).toMatchObject({
      code: "invalid_argument",
      message:
        "The sound to append has 48,000 samples a second in 1 channel, and the one it follows 48,000 in 2: " +
        "nothing is resampled or mixed down that a call did not ask for.",
      details: { sample_rate: [48_000, 48_000], channels: [2, 1] },
    })
  })

  test("that makes a sound too long to write is refused before anything is made", () => {
    expect(thrownBy(() => appended(soundOf(1, [1]), fullSound(), 0))).toMatchObject(tooLong)
  })

  test("takes the room for the two through `roomFor`", () => {
    const [first, next] = [soundOf(1, [1, 2]), soundOf(1, [3])]
    expect(thrownWithoutRoom(() => appended(first, next, 1))).toMatchObject(noRoomFor(4))
  })

  test("takes a gap of a whole number of samples alone", () => {
    expect(thrownBy(() => appended(soundOf(1, [1]), soundOf(1, [2]), 1.5))).toMatchObject(notWhole)
  })

  test("can put a sound after itself", () => {
    const sound = soundOf(2, [1, 2, 3, 4])
    expect([...appended(sound, sound, 1).samples]).toEqual([1, 2, 3, 4, 0, 0, 1, 2, 3, 4])
  })

  test("takes of two parts of some samples the parts alone", () => {
    const first = ranged(soundOf(1, [1, 2, 3]), { start: 1 })
    const second = ranged(soundOf(1, [4, 5, 6]), { start: 2 })
    expect([...appended(first, second, 1).samples]).toEqual([2, 3, 0, 6])
  })
})

describe("a move", () => {
  const named = (): Sound => ({ ...soundOf(2, [1, 2, 3, 4], ["FL", "FR"]), rate: 44_100 })

  test.each<[string, () => Sound]>([
    ["a range", () => ranged(named(), { start: 1 })],
    ["silence", () => padded(named(), { before: 1, after: 1 })],
    ["a reversal", () => reversed(named())],
    ["a joining", () => appended(named(), named(), 1)],
  ])("by %s keeps the rate, the channels and the names", (_, move) => {
    expect(move()).toMatchObject({ rate: 44_100, channels: 2, names: ["FL", "FR"] })
  })
})
