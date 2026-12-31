import { describe, expect, test } from "bun:test"
import { tangent } from "./kweighting"
import { cosine, PI, sine } from "./sine"

/**
 * How far from the runtime's own a sine or a cosine may lie: the runtime's functions are approximations that differ
 * between runtimes in their last digit.
 */
const MOST_APART = 4.5e-16

describe("the sine and the cosine", () => {
  const angles = Array.from({ length: 1001 }, (_, at) => ((PI / 2) * at) / 1000)

  test("are 0 and 1 at 0", () => {
    expect(sine(0)).toBe(0)
    expect(cosine(0)).toBe(1)
  })

  test("are close to the runtime's own up to a quarter turn", () => {
    expect(Math.max(...angles.map((x) => Math.abs(sine(x) - Math.sin(x))))).toBeLessThanOrEqual(MOST_APART)
    expect(Math.max(...angles.map((x) => Math.abs(cosine(x) - Math.cos(x))))).toBeLessThanOrEqual(MOST_APART)
  })

  test("give the tangent bit for bit", () => {
    expect(angles.filter((x) => !Object.is(tangent(x), sine(x) / cosine(x)))).toEqual([])
  })
})
