import { describe, expect, test } from "bun:test"
import { failureOf, soundOf } from "../edit/edit.testing"
import { NONE, run, type Given } from "./create.testing"

/** A sound of one channel, 96 frames long: 0.002 seconds. */
const mono = () => soundOf(1, new Float64Array(96).fill(0.25), ["FC"])

describe("what a resampling did", () => {
  const resampler = "kaiser_sinc_64"

  test.each<[given: Given[number], ran: object]>([
    [
      { op: "rate", sample_rate: 8000 },
      { op: "rate", sample_rate: 8000, resampler, samples: 16, seconds: 0.002 },
    ],
    [
      { op: "rate", sample_rate: 48_000 },
      { op: "rate", sample_rate: 48_000, samples: 96, seconds: 0.002 },
    ],
    [
      { op: "pitch", semitones: 12 },
      { op: "pitch", semitones: 12, resampler, samples: 48, seconds: 0.001 },
    ],
    [
      { op: "pitch", semitones: 0 },
      { op: "pitch", semitones: 0, samples: 96, seconds: 0.002 },
    ],
  ])("is given of %j", async (given, ran) => {
    const made = await run(mono(), [given])
    expect(made.ran).toStrictEqual([ran as never])
  })
})

describe("an operation after a change of rate", () => {
  const down = { op: "rate", sample_rate: 8000 } as const

  test("takes its seconds at the new rate", async () => {
    const made = await run(mono(), [down, { op: "pad", unit: "seconds", after: 1 }])
    expect(made.ran[1]).toMatchObject({ after_samples: 8000, samples: 8016, seconds: 1.002 })
    expect(made.sound.rate).toBe(8000)
  })

  test("joins a sound of the new rate", async () => {
    const joined = () => ({ sound: { ...soundOf(1, [0.5]), rate: 8000 }, source: 1 })
    const made = await run(mono(), [down, { op: "append", path: "b.wav" }], { joined })
    expect(made.sound.samples).toHaveLength(17)
  })

  test("refuses a sound of the old rate", async () => {
    const joined = () => ({ sound: soundOf(1, [0.5]), source: 1 })
    expect(await failureOf(run(mono(), [down, { op: "append", path: "b.wav" }], { joined }))).toMatchObject({
      code: "invalid_argument",
      details: { operation: 2, sample_rate: [8000, 48_000] },
    })
  })
})

describe("a resampling", () => {
  test.each<[said: string, given: Given[number]]>([
    ["a rate", { op: "rate", sample_rate: 96_000 }],
    ["a pitch", { op: "pitch", semitones: -12 }],
  ])("is handed the pause of the call: %s", async (_, given) => {
    let pauses = 0
    const pause = () => {
      pauses++
    }
    // Two pieces of new frames.
    await run(soundOf(1, new Float64Array(70_000)), [given], { ...NONE, pause })
    expect(pauses).toBe(1)
  })

  test("is refused with its place and name", async () => {
    const sound = { ...mono(), rate: 192_000 }
    expect(await failureOf(run(sound, [{ op: "reverse" }, { op: "rate", sample_rate: 700 }]))).toMatchObject({
      code: "invalid_argument",
      message: expect.stringContaining("Operation 2 (rate): The rate goes from 192,000 to 700 samples a second"),
      details: { operation: 2, limit_factor: 256 },
    })
  })
})
