import { describe, expect, test } from "bun:test"
import type { AudioReadInput } from "./schemas"
import { thresholdsOf, type Held } from "./thresholds"

/** A call's arguments with these thresholds. */
function call(thresholds: Partial<AudioReadInput>): AudioReadInput {
  return { method: "measure", path: "sound.wav", ...thresholds }
}

/** The numbers of a result: a loudness, a true peak's level and a sample peak's. */
function held(integrated = -14.3, truePeak = -1, samplePeak = -1): Held {
  return {
    loudness: { method: "itu_r_bs_1770_5", integrated },
    true_peak: { level: truePeak },
    peak: { magnitude: 0.89, level: samplePeak },
  }
}

describe("the answer to a target of the loudness", () => {
  test.each([
    [-14.3, -14, 0.3, true],
    [-14.3, -14, 0.29, false],
    [-13.7, -14, 0.3, true],
    [-13.7, -14, 0.29, false],
    [-14.54, -14, 0.5, false],
    [-14.5, -14, 0.5, true],
    [-23.01, -23, 0.01, true],
    [-14, -14, 0, true],
    [-14.01, -14, 0, false],
  ])("is whether %p lies within %p of %p: %p", (integrated, given, tolerance, met) => {
    const args = call({ target_loudness: given, loudness_tolerance: tolerance })
    expect(thresholdsOf(args, held(integrated))).toEqual([
      { name: "target_loudness", given, tolerance, measured: integrated, met },
    ])
  })

  test("takes a tolerance of 0 where the call gives none", () => {
    expect(thresholdsOf(call({ target_loudness: -14.3 }), held())).toEqual([
      { name: "target_loudness", given: -14.3, tolerance: 0, measured: -14.3, met: true },
    ])
  })
})

describe.each([
  ["max_true_peak", (level: number) => held(-14, level, 0)],
  ["max_sample_peak", (level: number) => held(-14, 0, level)],
] as const)("the answer to %s", (name, of) => {
  test.each([
    [-1, -1, true],
    [-0.99, -1, false],
    [-1.01, -1, true],
    [0.29, 0.29, true],
  ])("is whether %p is at most %p: %p", (measured, given, met) => {
    expect(thresholdsOf(call({ [name]: given }), of(measured))).toEqual([{ name, given, measured, met }])
  })
})

describe("the answers to several thresholds", () => {
  const args = call({ max_sample_peak: -1, max_true_peak: -2, target_loudness: -14 })

  test("come with the loudness first, then the true peak, then the sample peak", () => {
    expect(thresholdsOf(args, held())!.map(({ name }) => name)).toEqual([
      "target_loudness",
      "max_true_peak",
      "max_sample_peak",
    ])
  })

  test("say why a number is not there, and never that it was not met", () => {
    const absent: Held = {
      loudness: { method: "itu_r_bs_1770_5", absent: { integrated: "Too short." } },
      true_peak: { absent: { level: "A magnitude of 0 has no level." } },
      peak: { magnitude: 0, absent: { level: "A magnitude of 0 has no level." } },
    }
    expect(thresholdsOf(args, absent)).toStrictEqual([
      { name: "target_loudness", given: -14, tolerance: 0, absent: { measured: "Too short." } },
      { name: "max_true_peak", given: -2, absent: { measured: "A magnitude of 0 has no level." } },
      { name: "max_sample_peak", given: -1, absent: { measured: "A magnitude of 0 has no level." } },
    ])
  })

  test("say that the samples were not read, where nothing was measured", () => {
    const absent = { measured: "The samples were not read." }
    expect(thresholdsOf(args, {})).toStrictEqual([
      { name: "target_loudness", given: -14, tolerance: 0, absent },
      { name: "max_true_peak", given: -2, absent },
      { name: "max_sample_peak", given: -1, absent },
    ])
  })

  test("are none where the call gave no threshold", () => {
    expect(thresholdsOf(call({}), held())).toBeUndefined()
    expect(thresholdsOf(call({ loudness_tolerance: 1 }), held())).toBeUndefined()
  })
})
