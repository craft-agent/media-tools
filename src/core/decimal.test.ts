import { describe, expect, test } from "bun:test"
import { cutDecimalOf, decimalOf, upperDecimalOf } from "./decimal"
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

describe("a fraction cut to decimals", () => {
  test.each<[numerator: bigint, denominator: bigint, digits: number, number: number]>([
    [1n, 2n, 0, 0],
    [5n, 2n, 0, 2],
    [10_005n, 10_000n, 3, 1],
    [10_009n, 10_000n, 3, 1],
    [10_010n, 10_000n, 3, 1.001],
    [44_999n, 10_000n, 3, 4.499],
    [2n, 3n, 3, 0.666],
    [-2n, 3n, 3, -0.666],
    [-10_009n, 10_000n, 3, -1],
  ])("is never further from zero than the fraction: %p over %p at %p", (numerator, denominator, digits, number) => {
    expect(cutDecimalOf(numerator, denominator, digits)).toBe(number)
  })

  test("is the fraction itself where it ends within the decimals", () => {
    expect(cutDecimalOf(1045n, 1000n, 3)).toBe(1.045)
    expect(cutDecimalOf(21n, 1n, 3)).toBe(21)
    expect(cutDecimalOf(1n, 8n, 3)).toBe(0.125)
  })

  test("is 0 and never -0 where a negative fraction is cut to it", () => {
    expect(Object.is(cutDecimalOf(-1n, 3n, 0), 0)).toBe(true)
    expect(Object.is(cutDecimalOf(-9n, 10_000n, 3), 0)).toBe(true)
  })

  test("is refused as a caller's bug as a rounded one is", () => {
    for (const [denominator, digits] of [
      [0n, 3],
      [1n, 16],
      [1n, 1.5],
    ] as const) {
      let thrown: unknown
      try {
        cutDecimalOf(1n, denominator, digits)
      } catch (error) {
        thrown = error
      }
      expect(isToolError(thrown) && thrown.code).toBe("internal_error")
    }
  })
})

describe("a fraction brought up to decimals", () => {
  test.each<[numerator: bigint, denominator: bigint, digits: number, number: number]>([
    [1n, 2n, 0, 1],
    [1n, 3n, 0, 1],
    [5n, 2n, 0, 3],
    [10_001n, 10_000n, 3, 1.001],
    [10_010n, 10_000n, 3, 1.001],
    [10_011n, 10_000n, 3, 1.002],
    [9_999n, 10_000n, 3, 1],
    [19_991n, 10_000n, 3, 2],
    [1n, 3n, 3, 0.334],
    [2n, 3n, 3, 0.667],
    [-2n, 3n, 3, -0.666],
    [-996n, 1000n, 2, -0.99],
    [-10_009n, 10_000n, 3, -1],
  ])("is never under the fraction: %p over %p at %p", (numerator, denominator, digits, number) => {
    expect(upperDecimalOf(numerator, denominator, digits)).toBe(number)
  })

  test("is the fraction itself where it ends within the decimals", () => {
    expect(upperDecimalOf(1045n, 1000n, 3)).toBe(1.045)
    expect(upperDecimalOf(-1045n, 1000n, 3)).toBe(-1.045)
    expect(upperDecimalOf(21n, 1n, 3)).toBe(21)
    expect(upperDecimalOf(1n, 8n, 3)).toBe(0.125)
  })

  test("is 0 and never -0 where a negative fraction comes up to it", () => {
    expect(Object.is(upperDecimalOf(-1n, 3n, 0), 0)).toBe(true)
    expect(Object.is(upperDecimalOf(-9n, 10_000n, 3), 0)).toBe(true)
    expect(Object.is(upperDecimalOf(0n, 7n, 3), 0)).toBe(true)
  })

  test("is refused as a caller's bug as a rounded one is, above 0 and under it", () => {
    for (const [numerator, denominator, digits] of [
      [1n, 0n, 3],
      [-1n, 0n, 3],
      [1n, 1n, 16],
      [-1n, 1n, 16],
      [1n, 1n, 1.5],
    ] as const) {
      let thrown: unknown
      try {
        upperDecimalOf(numerator, denominator, digits)
      } catch (error) {
        thrown = error
      }
      expect(isToolError(thrown) && thrown.code).toBe("internal_error")
    }
  })
})
