import { describe, expect, test } from "bun:test"
import { metersOf, type MetersHow } from "./meters"
import type { AudioReadInput } from "./schemas"

/** The meters of a mono sound at 1,000 samples a second, measured by a call with these arguments. */
function meters(args: Partial<AudioReadInput> = {}, how: Partial<MetersHow> = {}, samples: number[] = []) {
  const made = metersOf(
    { rate: 1000, channels: 1 },
    { args: { method: "measure", path: "sound", ...args }, limit: 50, weights: [1], ...how },
  )
  made.take(Float64Array.from(samples))
  return made
}

describe("the meters of a sound", () => {
  test("refuse a window that holds no sample before any sample is taken", () => {
    expect(() => meters({ start: 1, end: 1.0001 })).toThrow("The window holds no sample")
  })

  test("refuse a sound of no sample", () => {
    expect(() => meters().done()).toThrow("The sound holds no sample, so there is nothing to measure.")
  })

  test("refuse a window that starts at the last sample or past it", () => {
    for (const start of [0.002, 2]) {
      expect(() => meters({ start }, {}, [0, 0]).done()).toThrow(
        `The window starts at sample ${(start * 1000).toLocaleString("en-US")}, and the sound holds 2.`,
      )
    }
  })

  test("count what their lists do not hold", () => {
    const { parts, left } = meters({ min_silence: 0.001 }, { limit: 1 }, [1, 0, 1, 0, 1]).done()
    expect(left).toEqual({ "full_scale.list": 2, "silence.inside.list": 1 })
    expect([parts.full_scale.runs, parts.silence.inside!.count]).toEqual([3, 2])
  })

  test("leave nothing off where the lists are whole", () => {
    expect(meters({}, {}, [1, 0]).done().left).toEqual({})
  })

  test("take a silent stretch of one frame for a length under half a sample", () => {
    expect(meters({ min_silence: 0.0001 }, {}, [1, 0, 1]).done().parts.silence.inside!.min).toEqual({
      samples: 1,
      seconds: 0.001,
    })
  })

  test("take the loudness at no rate under the least one", () => {
    const { parts, notRun } = meters({}, {}, [1]).done()
    expect(parts.loudness.blocks).toBeUndefined()
    expect(notRun.map(({ reason }) => reason)).toEqual(["low_rate", "low_rate"])
  })
})
