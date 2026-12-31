import { describe, expect, test } from "bun:test"
import { tangent } from "./kweighting"
import { cosine, PI, sine, sineOfHalfTurns } from "./sine"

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

describe("the sine of half turns", () => {
  test.each([
    [0, 0],
    [0.5, 0.9999999999999999],
    [1, -0],
    [1.5, -0.9999999999999999],
    [2, 0],
    [63.5, -0.9999999999999999],
  ])("of %d is %d", (v, expected) => {
    expect(sineOfHalfTurns(v)).toBe(expected)
  })

  test("is 0 of an even number of half turns and -0 of an odd one, exactly", () => {
    const whole = Array.from({ length: 65 }, (_, v) => v)
    expect(whole.filter((v) => !Object.is(sineOfHalfTurns(v), v % 2 === 0 ? 0 : -0))).toEqual([])
  })

  // The runtime is asked for the angle past the last whole turn: `Math.PI * v` itself is rounded by more than 1e-15.
  test("is close to the runtime's own up to 64 half turns", () => {
    const numbers = Array.from({ length: 500 }, (_, at) => at * 0.1277)
    const apart = numbers.map((v) => Math.abs(sineOfHalfTurns(v) - Math.sin(Math.PI * (v % 2))))
    expect(Math.max(...apart)).toBeLessThanOrEqual(1e-15)
  })
})
