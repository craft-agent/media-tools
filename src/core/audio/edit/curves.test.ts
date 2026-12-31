import { describe, expect, test } from "bun:test"
import { PI, sine } from "../sine"
import { type Curve, curveAt, CURVES, fadeIn } from "./curves"
import { thrownBy } from "./edit.testing"

/** The curves that are not a straight line. */
const BENT: Curve[] = ["quarter_sine", "half_cosine"]

/** How far a value taken from a curve, or a sum of two, may lie from the one it stands for. */
const MOST_APART = 2.3e-16

describe("a curve", () => {
  test("is t along linear, and the sine and its square at a half", () => {
    expect(curveAt("linear", 0.25)).toBe(0.25)
    expect(curveAt("quarter_sine", 0.5)).toBe(sine(PI / 4))
    expect(curveAt("half_cosine", 0.5)).toBe(sine(PI / 4) * sine(PI / 4))
  })

  test.each<[Curve, number, number]>([
    ["quarter_sine", 1 / 3, 0.5],
    ["half_cosine", 1 / 3, 0.25],
    ["half_cosine", 2 / 3, 0.75],
    ["quarter_sine", 2 / 3, Math.sqrt(0.75)],
  ])("along %s at %d is %d", (curve, t, expected) => {
    expect(Math.abs(curveAt(curve, t) - expected)).toBeLessThanOrEqual(MOST_APART)
  })

  test("that is none of the listed ones is a tool's mistake", () => {
    expect(thrownBy(() => curveAt("cubic" as Curve, 0.25))).toMatchObject({
      code: "internal_error",
      message: "A fade runs along one of the curves the conventions list.",
    })
  })
})

describe("a fade in", () => {
  /** How far a fade in and a fade out of one length are from adding up to 1, and how far they may be. */
  const SUMS: Record<Curve, { off: (into: number, out: number) => number; most: number }> = {
    linear: { off: (into, out) => Math.abs(into + out - 1), most: 0 },
    half_cosine: { off: (into, out) => Math.abs(into + out - 1), most: MOST_APART },
    quarter_sine: { off: (into, out) => Math.abs(into * into + out * out - 1), most: 4.5e-16 },
  }

  test.each([...CURVES])("along %s rises from over 0 to at most 1 and meets its fade out", (curve) => {
    const { off, most } = SUMS[curve]
    for (const n of [1, 2, 3, 4, 5, 7, 48, 441, 1000, 48000]) {
      const wrong: number[] = []
      let before = 0
      for (let i = 0; i < n; i++) {
        const into = fadeIn(curve, i, n)
        const out = fadeIn(curve, n - 1 - i, n)
        if (!(into > 0 && into <= 1 && into >= before && off(into, out) <= most)) wrong.push(i)
        before = into
      }
      expect({ n, wrong }).toEqual({ n, wrong: [] })
    }
  })

  test.each(BENT.flatMap((curve) => [49_810_586, 400_000_000].map((n): [Curve, number] => [curve, n])))(
    "along %s of %i samples stays over 0 and at most 1 at its ends",
    (curve, n) => {
      for (let i = 0; i < 4; i++) {
        expect(fadeIn(curve, i, n)).toBeGreaterThan(0)
        expect(fadeIn(curve, n - 1 - i, n)).toBeLessThanOrEqual(1)
      }
    },
  )

  test("keeps the first sample of the longest fade along half_cosine over 0", () => {
    const first = fadeIn("half_cosine", 0, 400_000_000)
    expect(first).toBeGreaterThan(0)
    expect(first).toBeLessThan(1e-17)
  })
})
