import { describe, expect, test } from "bun:test"
import { soundOf } from "../edit/edit.testing"
import type { ApplyHow } from "./apply"
import { NONE, ramp, run, type Given } from "./create.testing"

/** A sound of one channel, 96 frames long: 0.002 seconds. */
const mono = () => soundOf(1, ramp(96), ["FC"])

/** The same at 8 samples a second. */
const slow = () => ({ ...soundOf(1, ramp(8)), rate: 8 })

/** An `append` that joins a sound of 48 frames, the first after the source. */
const JOINING: ApplyHow = { ...NONE, joined: () => ({ sound: soundOf(1, ramp(48)), source: 1 }) }

describe("what an operation did", () => {
  test.each<[given: Given[number], ran: object]>([
    [
      { op: "range", unit: "samples", start: 48, end: 96 },
      {
        op: "range",
        unit: "samples",
        start: 48,
        end: 96,
        start_sample: 48,
        end_sample: 96,
        samples: 48,
        seconds: 0.001,
      },
    ],
    [
      { op: "range", unit: "seconds", start: 0.001 },
      { op: "range", unit: "seconds", start: 0.001, start_sample: 48, samples: 48, seconds: 0.001 },
    ],
    [
      { op: "range", unit: "seconds", end: 0.001 },
      { op: "range", unit: "seconds", end: 0.001, start_sample: 0, end_sample: 48, samples: 48, seconds: 0.001 },
    ],
    [
      { op: "pad", unit: "seconds", before: 0.001, after: 0.002 },
      {
        op: "pad",
        unit: "seconds",
        before: 0.001,
        after: 0.002,
        before_samples: 48,
        after_samples: 96,
        samples: 240,
        seconds: 0.005,
      },
    ],
    [
      { op: "pad", unit: "samples", before: 48 },
      {
        op: "pad",
        unit: "samples",
        before: 48,
        after: 0,
        before_samples: 48,
        after_samples: 0,
        samples: 144,
        seconds: 0.003,
      },
    ],
    [
      { op: "fade", unit: "seconds", direction: "in", length: 0.001, curve: "linear" },
      {
        op: "fade",
        unit: "seconds",
        direction: "in",
        length: 0.001,
        curve: "linear",
        length_samples: 48,
        samples: 96,
        seconds: 0.002,
      },
    ],
    [
      { op: "fade", unit: "samples", direction: "out", length: 96, curve: "half_cosine" },
      {
        op: "fade",
        unit: "samples",
        direction: "out",
        length: 96,
        curve: "half_cosine",
        length_samples: 96,
        samples: 96,
        seconds: 0.002,
      },
    ],
    [
      { op: "gain", decibels: -6 },
      { op: "gain", decibels: -6, samples: 96, seconds: 0.002 },
    ],
    [{ op: "reverse" }, { op: "reverse", samples: 96, seconds: 0.002 }],
  ])("is given of %j", async (given, ran) => {
    const made = await run(mono(), [given])
    expect(made.ran).toStrictEqual([ran as never])
  })

  test.each([
    ["seconds", 0.001, 48],
    ["samples", 24, 24],
  ] as const)("of a joining gives the source and the gap in %s", async (unit, gap, frames) => {
    const made = await run(mono(), [{ op: "append", path: "b.wav", stream: 0, unit, gap }], JOINING)
    const samples = 96 + frames + 48
    expect(made.ran).toStrictEqual([
      { op: "append", source: 1, unit, gap, gap_samples: frames, samples, seconds: samples / 48_000 },
    ])
    expect(made.sound.samples).toHaveLength(samples)
  })

  test("of a joining with no gap gives one of 0, and no unit", async () => {
    const made = await run(mono(), [{ op: "append", path: "b.wav" }], JOINING)
    expect(made.ran).toStrictEqual([{ op: "append", source: 1, gap: 0, gap_samples: 0, samples: 144, seconds: 0.003 }])
  })
})

describe("a time between two samples", () => {
  test.each([
    [0.3125, 3],
    [0.1875, 2],
  ])("of %d seconds at 8 samples a second goes to sample %d", async (start, sample) => {
    const made = await run(slow(), [{ op: "range", unit: "seconds", start }])
    expect(made.ran).toMatchObject([{ start_sample: sample, samples: 8 - sample }])
    expect(made.sound.samples[0]).toBe(sample / 1024)
  })
})

describe("the end of a range", () => {
  test.each([
    ["samples", 97, 97],
    ["seconds", 0.003, 144],
  ] as const)("is said to be cut where it lay past the sound, in %s", async (unit, end, sample) => {
    const made = await run(mono(), [{ op: "range", unit, end }])
    expect(made.ran).toMatchObject([{ end, end_sample: sample, end_cut: true, samples: 96 }])
  })

  test("is none where the range gives no end", async () => {
    const made = await run(mono(), [{ op: "range", unit: "samples", start: 1 }])
    expect(made.ran[0]).not.toHaveProperty("end_sample")
  })

  test.each<[given: Given[number]]>([
    [{ op: "range", unit: "samples", end: 96 }],
    [{ op: "range", unit: "seconds", end: 0.002 }],
    [{ op: "range", unit: "samples", start: 1 }],
  ])("is not said to be cut otherwise: %j", async (given) => {
    const made = await run(mono(), [given])
    expect(made.ran[0]).not.toHaveProperty("end_cut")
  })
})

describe("a change of channels", () => {
  test("gives the RMS level before and after it, and the word of the layout it left", async () => {
    const stereo = soundOf(2, [0.5, 0, 0.5, 0], ["FL", "FR"])
    const made = await run(stereo, [{ op: "channels", matrix: "mean" }])
    expect(made.ran).toStrictEqual([
      {
        op: "channels",
        matrix: "mean",
        channels: 1,
        channel_layout: "mono",
        rms_before: { level: -9.03 },
        rms_after: { level: -12.04 },
        samples: 2,
        seconds: 0.000042,
      },
    ])
  })

  test("names two channels it makes by their layout", async () => {
    const made = await run(soundOf(1, [0.5]), [{ op: "channels", matrix: "copy" }])
    expect(made.ran).toMatchObject([{ channels: 2, channel_layout: "stereo" }])
  })

  test.each([
    [0, "A mean square of 0 has no level."],
    [1e-200, "The samples are so small that their squares are 0 as numbers, so their mean square has no level."],
  ])("of samples of %d gives no level, and why", async (sample, why) => {
    const made = await run(soundOf(2, [sample, sample]), [{ op: "channels", matrix: "mean" }])
    const absent = { absent: { level: why } }
    expect(made.ran).toMatchObject([{ rms_before: absent, rms_after: absent }])
  })
})
