import { describe, expect, test } from "bun:test"
import { kWeightingAt, LEAST_K_WEIGHTED_RATE, tangent, transformedAt } from "./kweighting"

const PRINTED = {
  shelf: [1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585],
  highPass: [1, -2, 1, -1.99004745483398, 0.99007225036621],
}

describe("the K-weighting", () => {
  test("is the printed coefficients at 48,000, which the transform gives too", () => {
    expect<unknown>(kWeightingAt(48000)).toEqual(PRINTED)
    const transformed = transformedAt(48000)
    for (const filter of ["shelf", "highPass"] as const) {
      transformed[filter].forEach((value, at) => {
        expect(Math.abs(value - PRINTED[filter][at]!)).toBeLessThanOrEqual(2e-15)
      })
    }
  })

  test.each<[number, unknown]>([
    [
      44100,
      {
        shelf: [1.5308412300503478, -2.6509799951547297, 1.169079079921587, -1.6636551132560204, 0.7125954280732254],
        highPass: [1, -2, 1, -1.989169673629796, 0.9891990357870393],
      },
    ],
    [
      8000,
      {
        shelf: [1.3216235689299776, -0.7262554913156911, 0.2981262460162007, -0.2933807824149212, 0.18687510604540827],
        highPass: [1, -2, 1, -1.9410133428292178, 0.9418843041685022],
      },
    ],
  ])("has these coefficients at %i", (rate, expected) => {
    expect<unknown>(kWeightingAt(rate)).toEqual(expected)
  })

  /** The gain in dB that the two filters of a rate give together at a frequency. */
  function gainAt(rate: number, hz: number): number {
    const { shelf, highPass } = kWeightingAt(rate)!
    const angle = (2 * Math.PI * hz) / rate
    const magnitude = (c0: number, c1: number, c2: number): number =>
      Math.hypot(c0 + c1 * Math.cos(angle) + c2 * Math.cos(2 * angle), c1 * Math.sin(angle) + c2 * Math.sin(2 * angle))
    return [shelf, highPass].reduce(
      (gain, [b0, b1, b2, a1, a2]) => gain + 20 * Math.log10(magnitude(b0, b1, b2) / magnitude(1, a1, a2)),
      0,
    )
  }

  test.each([
    [2000, 48000, 3.07],
    [2000, 44100, 3.08],
    [2000, 96000, 3.05],
    [2000, 8000, 3.49],
    [100, 48000, -1.13],
    [100, 8000, -0.92],
  ])("gives at %i Hz and %i samples a second %d dB", (hz, rate, gain) => {
    expect(Math.abs(gainAt(rate, hz) - gain)).toBeLessThanOrEqual(0.005)
  })

  test("is given from the first rate above twice the frequency of the shelf", () => {
    expect(LEAST_K_WEIGHTED_RATE).toBe(Math.floor(2 * 1681.974450955533) + 1)
    expect(kWeightingAt(3363)).toBeUndefined()
    expect(kWeightingAt(3364)).toBeDefined()
  })
})

describe("the tangent", () => {
  const relative = (x: number): number => Math.abs(tangent(x) - Math.tan(x)) / Math.tan(x)
  const angles = (from: number, to: number): number[] =>
    Array.from({ length: 401 }, (_, at) => from + ((to - from) * at) / 400)

  test("is 0 at 0 and 1 at an eighth of a turn", () => {
    expect(tangent(0)).toBe(0)
    expect(Math.abs(tangent(3.141592653589793 / 4) - 1)).toBeLessThanOrEqual(2e-16)
  })

  // Angles at which the last term of the series of the cosine decides the last bits; almost everywhere it decides none.
  test.each([
    [1.4203452744999998, 6.596453805327107],
    [1.4637884942500001, 9.309413781393168],
    [1.5443596899999998, 37.817481536936626],
  ])("has these bits at %d", (angle, expected) => {
    expect(tangent(angle)).toBe(expected)
  })

  test("is close to the runtime's own", () => {
    expect(Math.max(...angles(0.001, 1.5).map(relative))).toBeLessThanOrEqual(4e-15)
    expect(Math.max(...angles(1.5, 1.57).map(relative))).toBeLessThanOrEqual(1e-12)
  })
})
