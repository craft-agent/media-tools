import { describe, expect, test } from "bun:test"
import { ToolError } from "../../errors"
import { soundOf } from "../edit/edit.testing"
import { faded } from "../edit/fade"
import { gained } from "../edit/gain"
import { matrixed } from "../edit/matrices"
import { appended, padded, ranged, reversed } from "../edit/moves"
import type { Sound } from "../edit/sound"
import { applied, atOperation, type ApplyHow } from "./apply"
import { operationsOf, type Operation } from "./operations"
import type { AudioCreateInput } from "./schemas"

/** The operations as a call lists them. */
type Given = NonNullable<AudioCreateInput["operations"]>

/** So many samples that rise from 0, each a number of its own. */
const ramp = (length: number) => Array.from({ length }, (_, index) => index / 1024)

/** A sound of one channel, 96 frames long: 0.002 seconds. */
const mono = () => soundOf(1, ramp(96), ["FC"])

/** The same at 8 samples a second. */
const slow = () => ({ ...soundOf(1, ramp(8)), rate: 8 })

/** What an `append` of no test that lists one is given. */
const NONE: ApplyHow = {
  joined: () => {
    throw new Error("Nothing is joined here.")
  },
}

/** An `append` that joins a sound of 48 frames, the first after the source. */
const JOINING: ApplyHow = { joined: () => ({ sound: soundOf(1, ramp(48)), source: 1 }) }

/** A call's operations applied to a sound. */
const run = (sound: Sound, given: Given, how: ApplyHow = NONE) => applied(sound, operationsOf(given), how)

/** What a call that must fail fails with. */
async function failureOf(running: Promise<unknown>): Promise<unknown> {
  try {
    await running
  } catch (error) {
    return error
  }
  throw new Error("Nothing was thrown.")
}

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

describe("operations applied in their order", () => {
  const source = () => soundOf(1, [0.125, 0.25, 0.375, 0.5])
  const pad = { op: "pad", unit: "samples", before: 1 } as const

  test.each<[given: Given, samples: number[]]>([
    [
      [{ op: "reverse" }, pad],
      [0, 0.5, 0.375, 0.25, 0.125],
    ],
    [
      [pad, { op: "reverse" }],
      [0.5, 0.375, 0.25, 0.125, 0],
    ],
  ])("give the sound that order says: %j", async (given, samples) => {
    const made = await run(source(), given)
    expect([...made.sound.samples]).toEqual(samples)
  })

  test("give the sound the edits give when called one after another", async () => {
    const stereo = () => soundOf(2, ramp(40), ["FL", "FR"])
    const next = () => soundOf(1, ramp(6))
    const made = await run(
      stereo(),
      [
        { op: "range", unit: "samples", start: 2, end: 18 },
        { op: "pad", unit: "samples", before: 3, after: 1 },
        { op: "fade", unit: "samples", direction: "in", length: 8, curve: "quarter_sine" },
        { op: "gain", decibels: -3 },
        { op: "reverse" },
        { op: "channels", matrix: "mean" },
        { op: "append", path: "b.wav", unit: "samples", gap: 2 },
      ],
      { joined: () => ({ sound: next(), source: 1 }) },
    )
    const cut = padded(ranged(stereo(), { start: 2, end: 18 }), { before: 3, after: 1 })
    const loud = gained(faded(cut, { direction: "in", frames: 8, curve: "quarter_sine" }), -3)
    expect(made.sound).toEqual(appended(matrixed(reversed(loud), "mean"), next(), 2))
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

describe("a joining", () => {
  test("is asked for once with its place, when its turn comes, and names the source it was given", async () => {
    const events: string[] = []
    const made = await run(
      mono(),
      [{ op: "reverse" }, { op: "append", path: "b.wav" }, { op: "append", path: "c.wav" }],
      {
        before: async (place) => {
          events.push(`before ${place}`)
        },
        joined: async (place) => {
          events.push(`joined ${place}`)
          return { sound: soundOf(1, [0.5]), source: place + 3 }
        },
      },
    )
    expect(events).toEqual(["before 1", "before 2", "joined 2", "before 3", "joined 3"])
    expect(made.ran.map(({ source }) => source)).toEqual([undefined, 5, 6])
  })
})

describe("an operation that fails", () => {
  const short = () => soundOf(1, ramp(4))

  test.each<[given: Given[number], said: string, details: object]>([
    [
      { op: "range", unit: "samples", start: 5 },
      "(range): The range holds no sample: it starts at sample 5, and the sound has 4.",
      { frames: 4 },
    ],
    [
      { op: "fade", unit: "seconds", direction: "in", length: 0.000001, curve: "linear" },
      "(fade): The fade holds no sample: a fade takes at least one.",
      {},
    ],
    [
      { op: "channels", matrix: "mean" },
      "(channels): The matrix mean makes one channel of two, and the sound has 1 channel, which it does not name.",
      { channels: 1 },
    ],
  ])("is refused with its place and name: %j", async (given, said, details) => {
    expect(await failureOf(run(short(), [{ op: "reverse" }, given]))).toMatchObject({
      code: "invalid_argument",
      message: `Operation 2 ${said}`,
      details: { operation: 2, ...details },
    })
  })

  test("is so where the joining is refused, keeping the details", async () => {
    const joined = () => ({ sound: { ...soundOf(1, [0.5]), rate: 44_100 }, source: 1 })
    const failure = await failureOf(run(short(), [{ op: "append", path: "b.wav" }], { joined }))
    expect(failure).toMatchObject({
      code: "invalid_argument",
      message:
        "Operation 1 (append): The sound to append has 44,100 samples a second in 1 channel, and the one it follows 48,000 in 1: nothing is resampled or mixed down that a call did not ask for.",
      details: { operation: 1, sample_rate: [48_000, 44_100], channels: [1, 1] },
    })
  })

  test("is worded with the place and the name of its operation, keeping its code", () => {
    const refusal = new ToolError("not_found", "No such file.")
    expect(atOperation(4, "append", refusal)).toMatchObject({
      code: "not_found",
      message: "Operation 4 (append): No such file.",
      details: { operation: 4 },
      cause: refusal,
    })
  })

  test("passes as it is where it is no refusal of an argument", async () => {
    const fade = { op: "fade", direction: "up", unit: "samples", length: 1, curve: "linear" } as unknown as Operation
    expect(await failureOf(applied(short(), [fade], NONE))).toMatchObject({
      code: "internal_error",
      message: "A fade runs in or out.",
    })
  })

  test.each([
    new ToolError("invalid_argument", "No such stream."),
    new ToolError("not_found", "No such file."),
    new Error("Something else."),
  ])("is not worded of what `joined` throws, which passes as it is: %s", async (thrown) => {
    const joined = () => Promise.reject(thrown)
    expect(await failureOf(run(short(), [{ op: "append", path: "b.wav" }], { joined }))).toBe(thrown)
  })

  test("is not run where `before` stops it, and what it throws passes as it is", async () => {
    const thrown = new ToolError("invalid_argument", "Stop here.")
    const sound = short()
    const before = (place: number) => {
      if (place === 2) throw thrown
    }
    const failure = await failureOf(run(sound, [{ op: "reverse" }, { op: "reverse" }], { ...NONE, before }))
    expect(failure).toBe(thrown)
    expect([...sound.samples]).toEqual(ramp(4).reverse())
  })
})
