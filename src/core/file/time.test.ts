import { describe, expect, test } from "bun:test"
import { add, fraction, less, seconds } from "./time"

const of = (ticks: number | bigint, perSecond: number | bigint) => fraction(ticks, perSecond)!

describe("a fraction of a second", () => {
  test("is none where a second holds no ticks, or fewer", () => {
    expect(fraction(1, 0)).toBeUndefined()
    expect(fraction(1, -30)).toBeUndefined()
    expect(fraction(0, 1)).toEqual({ ticks: 0n, perSecond: 1n })
  })

  test("is added to another without loss, and kept in lowest terms", () => {
    expect(add(of(1, 10), of(1, 10))).toEqual(of(1, 5))
    expect(add(of(1, 3), of(1, 6))).toEqual(of(1, 2))
    expect(add(of(1001, 30_000), of(1001, 30_000))).toEqual(of(1001, 15_000))
    expect(add(of(0, 1), of(7, 100))).toEqual(of(7, 100))
  })

  test("is compared with another of other ticks", () => {
    expect(less(of(1, 3), of(34, 100))).toBe(true)
    expect(less(of(34, 100), of(1, 3))).toBe(false)
    expect(less(of(1, 2), of(50, 100))).toBe(false)
  })
})

describe("a fraction in seconds", () => {
  test("is kept to the microsecond", () => {
    expect(seconds(of(3, 10))).toBe(0.3)
    expect(seconds(of(1, 3))).toBe(0.333333)
    expect(seconds(of(2, 3))).toBe(0.666667)
    expect(seconds(of(1001, 30_000))).toBe(0.033367)
    expect(seconds(of(60, 1))).toBe(60)
  })

  test("is rounded to the nearest, a half away from zero", () => {
    expect(seconds(of(5, 10_000_000))).toBe(0.000001)
    expect(seconds(of(4, 10_000_000))).toBe(0)
    expect(seconds(of(15, 10_000_000))).toBe(0.000002)
    expect(seconds(of(-5, 10_000_000))).toBe(-0.000001)
    expect(seconds(of(-4, 10_000_000))).toBe(0)
  })

  test("is the same number from a sum as from its parts in any order", () => {
    const parts = [of(1, 3), of(1, 7), of(1, 10)]
    const forwards = parts.reduce(add)
    const backwards = [...parts].reverse().reduce(add)
    expect(seconds(forwards)).toBe(seconds(backwards))
    expect(seconds(forwards)).toBe(0.57619)
  })

  test("is taken from ticks no number holds exactly", () => {
    expect(seconds(of(9_007_199_254_740_993n, 1_000_000_000n))).toBe(9_007_199.254741)
    expect(seconds(of(9_007_199_254_740_993n, 1_000_000_000_000_000n))).toBe(9.007199)
  })

  test("is read from its digits once, however many microseconds it is", () => {
    // More microseconds than a number counts exactly: the seconds are still the nearest number to the digits.
    expect(seconds(of(17_179_869_184_000_021n, 1_000_000n))).toBe(17_179_869_184.000021)
    expect(seconds(of(-17_179_869_184_000_021n, 1_000_000n))).toBe(-17_179_869_184.000021)
    expect(seconds(of(10n ** 303n, 1n))).toBe(1e303)
  })
})
