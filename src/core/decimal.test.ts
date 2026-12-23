import { describe, expect, test } from "bun:test"
import { decimalOf } from "./decimal"
import { isToolError } from "./errors"

describe("a fraction kept to decimals", () => {
  test.each<[numerator: bigint, denominator: bigint, digits: number, number: number]>([
    [1n, 2n, 0, 1],
    [-1n, 2n, 0, -1],
    [5n, 2n, 0, 3],
    [-5n, 2n, 0, -3],
    [10_005n, 10_000n, 3, 1.001],
    [-10_005n, 10_000n, 3, -1.001],
    [10_004n, 10_000n, 3, 1],
  ])("is rounded to the nearest, a half away from zero: %p over %p at %p", (numerator, denominator, digits, number) => {
    expect(decimalOf(numerator, denominator, digits)).toBe(number)
  })

  test("is cut where the fraction does not end", () => {
    expect(decimalOf(1n, 3n, 3)).toBe(0.333)
    expect(decimalOf(2n, 3n, 3)).toBe(0.667)
    expect(decimalOf(-2n, 3n, 3)).toBe(-0.667)
  })

  test("is kept from 0 to 15 decimals", () => {
    expect(decimalOf(7n, 3n, 0)).toBe(2)
    expect(decimalOf(1n, 3n, 15)).toBe(0.333333333333333)
    expect(decimalOf(2n, 3n, 15)).toBe(0.666666666666667)
    expect(decimalOf(1001n, 1000n, 15)).toBe(1.001)
  })

  test("is 0 and never -0 where a negative numerator rounds to it", () => {
    expect(Object.is(decimalOf(-1n, 3n, 0), 0)).toBe(true)
    expect(Object.is(decimalOf(-4n, 10_000n, 3), 0)).toBe(true)
    expect(Object.is(decimalOf(0n, 7n, 3), 0)).toBe(true)
  })

  test.each<[denominator: bigint, digits: number]>([
    [0n, 3],
    [-1n, 3],
    [1n, -1],
    [1n, 16],
    [1n, 1.5],
    [1n, Number.NaN],
  ])("is refused as a caller's bug over %p at %p decimals", (denominator, digits) => {
    let thrown: unknown
    try {
      decimalOf(1n, denominator, digits)
    } catch (error) {
      thrown = error
    }
    expect(isToolError(thrown) && thrown.code).toBe("internal_error")
  })
})
