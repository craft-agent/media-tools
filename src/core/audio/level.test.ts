import { describe, expect, test } from "bun:test"
import { isToolError } from "../errors"
import { exp10, levelOf, levelOfPower, log10, magnitudeOf, rounded, type Rounding } from "./level"

/** How far a result may be from the runtime's own, as a share of it. */
const CLOSE = 1e-15

/** Integers that look random, the same on every run. */
function integers(seed: number): () => number {
  let state = seed
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return state >>> 0
  }
}

/** Whether `log10` is as close to the runtime's own for each number. */
function expectLogarithms(numbers: number[]): void {
  for (const x of numbers) {
    const expected = Math.log10(x)
    expect(Math.abs(log10(x) - expected)).toBeLessThanOrEqual(CLOSE * Math.abs(expected))
  }
}

const view = new DataView(new ArrayBuffer(8))

/** The number so many steps of one unit in the last place from another, away from 0 for a step above 0. */
function stepped(x: number, by: bigint): number {
  view.setFloat64(0, x)
  view.setBigUint64(0, view.getBigUint64(0) + by)
  return view.getFloat64(0)
}

/** The code of the error a call fails with. */
function codeOf(call: () => unknown): string | undefined {
  try {
    call()
  } catch (error) {
    return isToolError(error) ? error.code : "not a tool error"
  }
  return undefined
}

/** The whole powers of ten that a number holds as near as it can. */
const WHOLE_POWERS = Array.from({ length: 45 }, (_, at) => at - 22)

describe("log10", () => {
  test("is exact for 1, 10, 100, a hundred thousandth and a half", () => {
    expect(log10(1)).toBe(0)
    expect(log10(10)).toBe(1)
    expect(log10(100)).toBe(2)
    expect(log10(0.00001)).toBe(-5)
    expect(log10(0.5)).toBe(-0.3010299956639812)
  })

  test("is close to the logarithm from the small numbers to the large", () => {
    expectLogarithms(Array.from({ length: 401 }, (_, at) => Math.pow(10, -300 + at * 1.5)))
  })

  test("is close to the logarithm within a millionth of 1", () => {
    for (let step = -1000; step <= 1000; step++) {
      const x = 1 + step * 1e-9
      expect(Math.abs(log10(x) - Math.log10(x))).toBeLessThanOrEqual(1e-17)
    }
  })

  test("is close to the logarithm of the smallest numbers", () => {
    expectLogarithms([5e-324, 2.2250738585072014e-308])
  })

  test("is within 2e-15 of the power for each whole power of ten from 1e-22 to 1e22", () => {
    for (const n of WHOLE_POWERS) expect(Math.abs(log10(Number(`1e${n}`)) - n)).toBeLessThanOrEqual(2e-15)
  })

  test("gives the level of a magnitude and of a mean square", () => {
    expect(Math.abs(levelOf(0.5) - -6.020599913279624)).toBeLessThan(1e-12)
    expect(Math.abs(levelOfPower(0.5) - -3.010299956639812)).toBeLessThan(1e-12)
  })

  test("refuses what is not a finite number above 0", () => {
    for (const x of [0, -0, -1, NaN, Infinity, -Infinity]) expect(codeOf(() => log10(x))).toBe("internal_error")
    expect(codeOf(() => levelOf(0))).toBe("internal_error")
    expect(codeOf(() => levelOfPower(0))).toBe("internal_error")
  })
})

describe("exp10", () => {
  test("is exact for whole powers", () => {
    const powers: [number, number][] = [
      [-3, 0.001],
      [-1, 0.1],
      [0, 1],
      [1, 10],
      [22, 1e22],
      [-22, 1e-22],
      [-30, 1e-30],
      [-15, 1e-15],
    ]
    for (const [power, expected] of powers) expect(exp10(power)).toBe(expected)
  })

  test("is close to the power of ten between them", () => {
    for (let at = 0; at <= 660; at++) {
      const x = -15 + at * 0.025
      const expected = Math.pow(10, x)
      expect(Math.abs(exp10(x) - expected)).toBeLessThanOrEqual(CLOSE * expected)
    }
  })

  test("gives the nearest number to each whole power of ten from -22 to 22", () => {
    for (const n of WHOLE_POWERS) expect(exp10(n)).toBe(Number(`1e${n}`))
  })

  test("is never smaller for a larger power next to a whole one", () => {
    for (let n = -3; n <= 3; n++) {
      const powers: number[] = []
      for (let step = -300; step <= 300; step++) {
        // The steps from 0 are the multiples of the smallest number, on either side.
        powers.push(n === 0 ? step * Number.MIN_VALUE : stepped(n, BigInt(step)))
      }
      powers.sort((a, b) => a - b)
      const results = powers.map(exp10)
      expect(results).toEqual([...results].sort((a, b) => a - b))
    }
  })

  test("gives the whole power just under it, where the rest rounds to 1", () => {
    expect(exp10(-1e-20)).toBe(1)
    expect(exp10(3 - 1e-17)).toBe(1000)
  })

  test("gives the magnitude of a level", () => {
    expect(magnitudeOf(-60)).toBe(0.001)
    expect(magnitudeOf(0)).toBe(1)
  })

  test("refuses a power outside -300 to 300", () => {
    for (const x of [NaN, Infinity, -Infinity, 300.5, -301, 1e20]) {
      expect(codeOf(() => exp10(x))).toBe("internal_error")
    }
    expect(codeOf(() => magnitudeOf(Infinity))).toBe("internal_error")
  })
})

/** The bits after the point of the smallest number: every finite number is a whole number of that step. */
const SMALLEST_STEP = 1074n

/** A finite number as the whole number of smallest steps it is exactly. */
function steps(x: number): bigint {
  view.setFloat64(0, x)
  const all = view.getBigUint64(0)
  const exponent = (all >> 52n) & 0x7ffn
  const fraction = all & ((1n << 52n) - 1n)
  const size = exponent === 0n ? fraction : (fraction + (1n << 52n)) << (exponent - 1n)
  return all >> 63n === 1n ? -size : size
}

/** The whole number of the last decimal that `rounded` has to give, worked out in whole numbers. */
function expectedMultiple(x: number, digits: number, rounding: Rounding): bigint {
  const scaled = steps(x) * 10n ** BigInt(digits)
  const one = 1n << SMALLEST_STEP
  if (rounding === "up") {
    // Division cuts toward zero, which is already up for a number under zero.
    const whole = scaled / one
    return scaled > whole * one ? whole + 1n : whole
  }
  const size = scaled < 0n ? -scaled : scaled
  const nearest = (2n * size + one) / (2n * one)
  return scaled < 0n ? -nearest : nearest
}

/** Whether no number is nearer than `result` to `multiple` times `10^-digits`: neither of those next to it. */
function isNearest(result: number, multiple: bigint, digits: number): boolean {
  const scale = 10n ** BigInt(digits)
  const distance = (y: number) => {
    const apart = steps(y) * scale - (multiple << SMALLEST_STEP)
    return apart < 0n ? -apart : apart
  }
  // The bits of 0 have no step down, so the numbers next to it are named.
  const neighbors = result === 0 ? [-Number.MIN_VALUE, Number.MIN_VALUE] : [stepped(result, -1n), stepped(result, 1n)]
  return Number.isFinite(result) && neighbors.every((other) => distance(result) <= distance(other))
}

/** A number of a random fraction, with the exponent its bits are to hold, from 0 to 2046. */
function numberOf(next: () => number, sign: number, exponent: number): number {
  view.setUint32(0, ((sign < 0 ? 0x80000000 : 0) | (exponent << 20) | (next() >>> 12)) >>> 0)
  view.setUint32(4, next())
  return view.getFloat64(0)
}

/** Numbers of every size, among them those whose decimals are hard to take. */
function numbersOfEverySize(): number[] {
  const next = integers(20_260_101)
  const numbers = [Number.MAX_VALUE, -Number.MAX_VALUE, 2 ** 50, -(2 ** 70)]
  for (let at = 0; at < 250; at++) {
    const sign = next() % 2 === 0 ? 1 : -1
    numbers.push(
      // Next to a half of a last decimal, where the exact value decides.
      (sign * ((next() % 100000) * 10 + 5)) / Math.pow(10, 1 + (next() % 7)),
      // A whole number of halvings, some of which are a half exactly.
      (sign * (next() % 100000)) / Math.pow(2, next() % 12),
      sign * next() * Math.pow(2, (next() % 80) - 60),
      numberOf(next, sign, next() % 2047),
      // From 2^50 to 2^70, the largest there are, and under 1e-300.
      numberOf(next, sign, 1023 + 50 + (next() % 20)),
      numberOf(next, sign, 2046),
      numberOf(next, sign, next() % 25),
      // Exact ties, of small whole numbers and of large ones.
      sign * ((next() % 1000) + 0.5),
      sign * ((next() % 1000) + 0.125),
      sign * (next() * 256 + 0.5),
      sign * (next() * 256 + 0.125),
    )
  }
  return numbers
}

describe("rounded", () => {
  test("takes a number to its decimals from its exact value", () => {
    const results: [number, number, number, number?][] = [
      [-0.996, 2, -1, -0.99],
      [-1.0049, 2, -1, -1],
      [1.005, 2, 1, 1.01],
      [0.285, 2, 0.28, 0.29],
      [2.5, 0, 3],
      [-2.5, 0, -3, -2],
      [0.125, 2, 0.13],
      [-0.125, 2, -0.13, -0.12],
      [1e-9, 6, 0, 0.000001],
      [-23.014999, 2, -23.01],
      [-6.02, 2, -6.02, -6.01],
    ]
    for (const [value, digits, nearest, up] of results) {
      expect(rounded(value, digits)).toBe(nearest)
      if (up !== undefined) expect(rounded(value, digits, "up")).toBe(up)
    }
  })

  test("never gives a zero below zero", () => {
    for (const result of [rounded(-1e-9, 6, "up"), rounded(0, 2), rounded(-0, 2), rounded(-0, 2, "up")]) {
      expect(Object.is(result, 0)).toBe(true)
    }
  })

  test("gives a large number back as itself", () => {
    const inputs: [number, number, Rounding?][] = [
      [9007199254740991, 1],
      [9007199254740991, 1, "up"],
      [9007199254740991, 6],
      [Number.MAX_VALUE, 1],
      [Number.MAX_VALUE, 6],
      [-Number.MAX_VALUE, 0, "up"],
      [10000000000.5, 6],
      [123456789012.34567, 6],
    ]
    for (const [value, digits, rounding] of inputs) expect(rounded(value, digits, rounding)).toBe(value)
  })

  test("gives the number nearest to the decimal that whole numbers give, over numbers of every size", () => {
    const wrong: [number, number, Rounding, number][] = []
    for (const x of numbersOfEverySize()) {
      for (let digits = 0; digits <= 6; digits++) {
        for (const rounding of ["nearest", "up"] as const) {
          const result = rounded(x, digits, rounding)
          // Up leaves a number that is already a multiple of the last decimal as it is.
          const kept = rounding === "up" && (steps(x) * 10n ** BigInt(digits)) % (1n << SMALLEST_STEP) === 0n
          if (
            !isNearest(result, expectedMultiple(x, digits, rounding), digits) ||
            (kept && result !== x) ||
            Object.is(result, -0)
          ) {
            wrong.push([x, digits, rounding, result])
          }
        }
      }
    }
    expect(wrong.slice(0, 5)).toEqual([])
  })

  test("refuses a number that is not finite and digits it does not take", () => {
    const calls: [number, number][] = [
      [NaN, 2],
      [Infinity, 2],
      [-Infinity, 2],
      [1, 7],
      [1, -1],
      [1, 1.5],
    ]
    for (const [value, digits] of calls) expect(codeOf(() => rounded(value, digits))).toBe("internal_error")
  })
})
