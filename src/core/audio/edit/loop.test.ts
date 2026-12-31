import { describe, expect, test } from "bun:test"
import { fadeIn } from "./curves"
import { fullSound, soundOf, thrownBy } from "./edit.testing"
import { looped, type Loop } from "./loop"

/** A sound of one channel of eight frames. */
const eight = () => soundOf(1, [0.5, 0.25, 0.125, 0, -0.125, -0.25, -0.5, -0.75])

describe("a loop", () => {
  test("shorter than the sound cuts it, and has no seam", () => {
    const sound = eight()
    const made = looped(sound, { frames: 3, crossfade: 0 }, 50)
    expect(Array.from(made.sound.samples)).toEqual([0.5, 0.25, 0.125])
    expect(made).toStrictEqual({ sound: made.sound, seams: 0, list: [] })
    expect(made.sound.samples.buffer).not.toBe(sound.samples.buffer)
  })

  test("with no crossfade repeats the sound as it is, with a seam at each repetition", () => {
    const made = looped(eight(), { frames: 20, crossfade: 0 }, 50)
    const once = Array.from(eight().samples)
    expect(Array.from(made.sound.samples)).toEqual([...once, ...once, ...once.slice(0, 4)])
    expect(made).toMatchObject({
      seams: 2,
      largest_step: 1.25,
      list: [
        { start: 8, end: 8, largest_step: 1.25 },
        { start: 16, end: 16, largest_step: 1.25 },
      ],
    })
  })

  test.each(["linear", "quarter_sine", "half_cosine"] as const)("crossfades each seam along %s", (curve) => {
    const x = Array.from(eight().samples)
    const made = looped(eight(), { frames: 12, crossfade: 4, curve }, 50)
    const head = [0, 1, 2, 3].map((i) => x[4 + i]! * fadeIn(curve, 3 - i, 4) + x[i]! * fadeIn(curve, i, 4))
    expect(Array.from(made.sound.samples)).toEqual([...x.slice(0, 4), ...head, ...head])
    expect(made.list.map(({ start, end }) => [start, end])).toEqual([
      [4, 8],
      [8, 12],
    ])
  })

  test.each([
    ["at its first sample", 7, 7],
    ["at its last", 9, 8],
    ["after it", 10, 8],
  ])("can end in a seam: %s", (_, frames, end) => {
    const made = looped(eight(), { frames, crossfade: 2, curve: "linear" }, 50)
    expect(made.sound.samples).toHaveLength(frames)
    expect(made.list).toMatchObject([{ start: 6, end }])
  })

  test("of a sound of one sample repeats it", () => {
    const made = looped(soundOf(1, [0.5]), { frames: 5, crossfade: 0 }, 2)
    expect(Array.from(made.sound.samples)).toEqual([0.5, 0.5, 0.5, 0.5, 0.5])
    expect(made).toMatchObject({
      seams: 4,
      largest_step: 0,
      list: [
        { start: 1, end: 1, largest_step: 0 },
        { start: 2, end: 2, largest_step: 0 },
      ],
    })
  })

  test("takes a step over every channel", () => {
    const sound = soundOf(2, [0, 0.5, 0, 0, 0, -0.25], ["FL", "FR"])
    const made = looped(sound, { frames: 4, crossfade: 0 }, 50)
    expect(made.sound).toMatchObject({ channels: 2, names: ["FL", "FR"] })
    expect(Array.from(made.sound.samples)).toEqual([0, 0.5, 0, 0, 0, -0.25, 0, 0.5])
    expect(made.list).toEqual([{ start: 3, end: 3, largest_step: 0.75 }])
  })

  test.each([
    [0, 0],
    [1, 1],
    [50, 2],
  ])("lists %d seams at most, and counts them all", (limit, listed) => {
    const made = looped(eight(), { frames: 20, crossfade: 0 }, limit)
    expect(made).toMatchObject({ seams: 2, largest_step: 1.25 })
    expect(made.list).toHaveLength(listed)
  })

  test("leaves the sound handed in as it was", () => {
    const sound = eight()
    looped(sound, { frames: 30, crossfade: 4, curve: "half_cosine" }, 50)
    expect(sound.samples).toEqual(eight().samples)
  })
})

describe("a loop that cannot be made", () => {
  test.each<[said: string, loop: Loop, refusal: object]>([
    ["of no sample", { frames: 0, crossfade: 0 }, { message: "The loop holds no sample: a loop takes at least one." }],
    [
      "with more than half of the sound crossfaded",
      { frames: 20, crossfade: 5, curve: "linear" },
      { message: "The crossfade takes 5 samples, more than half of the sound, which has 8.", details: { frames: 8 } },
    ],
  ])("is refused: %s", (_, loop, refusal) => {
    expect(thrownBy(() => looped(eight(), loop, 50))).toMatchObject({ code: "invalid_argument", ...refusal })
  })

  test.each([
    [3, 2, "The crossfade takes 2 samples, more than half of the sound, which has 3."],
    [1, 1, "The crossfade takes 1 sample, more than half of the sound, which has 1."],
  ])("is refused where half of its %d samples is no whole number and %d are crossfaded", (held, crossfade, message) => {
    const sound = soundOf(1, [0.5, 0.25, 0.125].slice(0, held))
    expect(thrownBy(() => looped(sound, { frames: 6, crossfade, curve: "linear" }, 50))).toMatchObject({
      code: "invalid_argument",
      message,
      details: { frames: held },
    })
  })

  test("takes a crossfade of half its samples, brought down to a whole number", () => {
    const made = looped(soundOf(1, [0.5, 0.25, 0.125]), { frames: 5, crossfade: 1, curve: "linear" }, 50)
    expect(made).toMatchObject({
      seams: 2,
      list: [
        { start: 2, end: 3 },
        { start: 4, end: 5 },
      ],
    })
  })

  test("is refused before anything is made where it is more than a tool writes", () => {
    expect(thrownBy(() => looped(fullSound(), { frames: 400_000_001, crossfade: 0 }, 50))).toMatchObject({
      code: "invalid_argument",
      details: { limit_samples: 400_000_000 },
    })
  })

  test("is refused where a crossfade makes a sample past what a sound holds", () => {
    const sound = soundOf(1, [3.4e38, 3.4e38, 3.4e38, 3.4e38])
    expect(thrownBy(() => looped(sound, { frames: 8, crossfade: 2, curve: "quarter_sine" }, 50))).toMatchObject({
      code: "invalid_argument",
      message: expect.stringContaining("at frame 2 of channel 0"),
    })
  })

  test.each<[said: string, loop: Loop]>([
    ["a crossfade with no curve", { frames: 10, crossfade: 2 }],
    ["a curve with no crossfade", { frames: 10, crossfade: 0, curve: "linear" }],
    ["a part of a sample", { frames: 10.5, crossfade: 0 }],
    ["a length under 0", { frames: -1, crossfade: 0 }],
    ["a part of a sample crossfaded", { frames: 10, crossfade: 0.5, curve: "linear" }],
  ])("is a tool's mistake: %s", (_, loop) => {
    expect(thrownBy(() => looped(eight(), loop, 50))).toMatchObject({ code: "internal_error" })
  })

  test("is a tool's mistake of a sound of no sample", () => {
    expect(thrownBy(() => looped(soundOf(1, []), { frames: 1, crossfade: 0 }, 50))).toMatchObject({
      code: "internal_error",
    })
  })
})
