import { describe, expect, test } from "bun:test"
import { failureOf, soundOf } from "../edit/edit.testing"
import { sped } from "../edit/speed"
import { mono, run, type Given } from "./create.testing"

/** A sound of one channel of four frames. */
const four = () => soundOf(1, [0.25, 0.5, 0.75, 1])

/** A loop of {@link four} to ten frames, with no crossfade. */
const TEN = { op: "loop", unit: "samples", length: 10 } as const

describe("what a change of speed did", () => {
  test.each<[given: Given[number], ran: object]>([
    [
      { op: "speed", factor: 2 },
      { op: "speed", factor: 2, method: "wsola", samples: 48, seconds: 0.001 },
    ],
    [
      { op: "speed", factor: 1 },
      { op: "speed", factor: 1, samples: 96, seconds: 0.002 },
    ],
  ])("is given of %j", async (given, ran) => {
    const made = await run(mono(), [given])
    expect(made.ran).toStrictEqual([ran as never])
    expect(made.left).toBe(0)
  })

  test("is handed the pause of the call", async () => {
    let pauses = 0
    const pause = () => {
      pauses++
    }
    const slow = () => ({ ...soundOf(1, new Float64Array(66)), rate: 40 })
    const made = await run(slow(), [{ op: "speed", factor: 2 }], { pause })
    expect(pauses).toBe(2)
    expect(made.sound.samples).toEqual((await sped(slow(), 2)).samples)
  })
})

describe("what a loop did", () => {
  test("is given with its seams", async () => {
    const made = await run(four(), [TEN])
    expect(made.ran).toStrictEqual([
      {
        op: "loop",
        unit: "samples",
        length: 10,
        crossfade: 0,
        length_samples: 10,
        crossfade_samples: 0,
        period_samples: 4,
        seams: {
          count: 2,
          largest_step: 0.75,
          list: [
            { start_sample: 4, end_sample: 4, largest_step: 0.75 },
            { start_sample: 8, end_sample: 8, largest_step: 0.75 },
          ],
        },
        samples: 10,
        seconds: 0.000208,
      },
    ])
  })

  test("gives each seam its own largest step", async () => {
    const made = await run(four(), [{ ...TEN, length: 8, crossfade: 2, curve: "linear" }])
    expect(made.ran[0]!.seams).toStrictEqual({
      count: 3,
      largest_step: 0.125,
      list: [
        { start_sample: 2, end_sample: 4, largest_step: 0.125 },
        { start_sample: 4, end_sample: 6, largest_step: 0 },
        { start_sample: 6, end_sample: 8, largest_step: 0 },
      ],
    })
  })

  test("has no largest step where there is no seam", async () => {
    const made = await run(four(), [{ ...TEN, length: 4 }])
    expect(made.ran[0]!.seams).toStrictEqual({ count: 0, list: [] })
  })

  test("takes its seconds at the rate the sound has at that step", async () => {
    const made = await run(mono(), [
      { op: "rate", sample_rate: 8000 },
      { op: "loop", unit: "seconds", length: 0.01, crossfade: 0.001, curve: "linear" },
    ])
    expect(made.ran[1]).toMatchObject({
      length: 0.01,
      crossfade: 0.001,
      curve: "linear",
      length_samples: 80,
      crossfade_samples: 8,
      period_samples: 8,
      seams: { count: 9 },
      samples: 80,
    })
  })

  test("is refused where the time of its crossfade comes to no sample", async () => {
    const slow = { ...mono(), rate: 8000 }
    const loop = { op: "loop", unit: "seconds", length: 0.02, crossfade: 0.00001, curve: "linear" } as const
    expect(await failureOf(run(slow, [loop]))).toMatchObject({
      code: "invalid_argument",
      message:
        "Operation 1 (loop): The crossfade holds no sample: a crossfade takes at least one, and a loop without one gives none.",
      details: { operation: 1 },
    })
  })

  test("has no crossfade where the call gives one of exactly 0, and no curve", async () => {
    const made = await run(four(), [{ ...TEN, crossfade: 0 }])
    expect(made.ran[0]).toMatchObject({ crossfade: 0, crossfade_samples: 0, period_samples: 4, samples: 10 })
  })

  test("counts what its lists left out, over every loop", async () => {
    const made = await run(four(), [TEN, { ...TEN, length: 40 }], { limit: 1 })
    expect(made.ran.map((ran) => [ran.seams!.count, ran.seams!.list.length])).toEqual([
      [2, 1],
      [3, 1],
    ])
    expect(made.left).toBe(3)
  })

  test("is refused with its place and name", async () => {
    const loop = { ...TEN, crossfade: 3, curve: "linear" } as const
    expect(await failureOf(run(four(), [{ op: "reverse" }, loop]))).toMatchObject({
      code: "invalid_argument",
      message: "Operation 2 (loop): The crossfade takes 3 samples, more than half of the sound, which has 4.",
      details: { operation: 2, frames: 4 },
    })
  })
})
