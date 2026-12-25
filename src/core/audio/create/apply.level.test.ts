import { describe, expect, test } from "bun:test"
import { failureOf, soundOf } from "../edit/edit.testing"
import type { Sound } from "../edit/sound"
import { applied, type ApplyHow } from "./apply"
import { operationsOf } from "./operations"
import type { AudioCreateInput } from "./schemas"

/** What an `append` of no test that lists one is given. */
const NONE: ApplyHow = {
  joined: () => {
    throw new Error("Nothing is joined here.")
  },
}

/** A call's operations applied to a sound. */
const run = (sound: Sound, given: NonNullable<AudioCreateInput["operations"]>, how: ApplyHow = NONE) =>
  applied(sound, operationsOf(given), how)

describe("a level", () => {
  const source = () => soundOf(1, [0.5])

  test("gives the measure before, the gain and the measure after", async () => {
    const made = await run(source(), [{ op: "level", measure: "peak", target: -1 }])
    expect(made.ran).toStrictEqual([
      {
        op: "level",
        measure: "peak",
        target: -1,
        measure_before: -6.02,
        decibels: 5.02,
        measure_after: -1,
        reached: true,
        samples: 1,
        seconds: 0.000021,
      },
    ])
  })

  test.each([
    [0, { decibels: 5.02, measure_after: -1, reached: true, true_peak_after: -1 }],
    [-3, { decibels: 3.02, measure_after: -3, reached: false, limited_by: "max_true_peak", true_peak_after: -3 }],
  ] as const)("under a ceiling of %d gives the true peak too, and whether it held", async (max_true_peak, did) => {
    const made = await run(source(), [{ op: "level", measure: "peak", target: -1.0, max_true_peak }])
    expect(made.ran).toStrictEqual([
      {
        op: "level",
        measure: "peak",
        target: -1,
        max_true_peak,
        measure_before: -6.02,
        true_peak_before: -6.02,
        ...did,
        samples: 1,
        seconds: 0.000021,
      },
    ])
  })

  test("is refused with its place and name", async () => {
    const running = run(soundOf(1, [0]), [{ op: "reverse" }, { op: "level", measure: "peak", target: -1 }])
    expect(await failureOf(running)).toMatchObject({
      code: "invalid_argument",
      message: "Operation 2 (level): The sound is silent, so it has no peak a gain could bring to a level.",
      details: { operation: 2, measure: "peak" },
    })
  })

  test("is handed the pause of the call", async () => {
    let pauses = 0
    // Two pieces, gone through before the gain and as the gain leaves them: a pause in each going through.
    const sound = soundOf(1, new Float64Array(262_145).fill(0.5))
    const pause = () => {
      pauses++
    }
    await run(sound, [{ op: "level", measure: "peak", target: -1 }], { ...NONE, pause })
    expect(pauses).toBe(2)
  })
})
