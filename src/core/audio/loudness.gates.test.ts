import { describe, expect, test } from "bun:test"
import { exp10 } from "./level"
import { ABSOLUTE_GATE, integratedOf, loudnessOf, rangeOf } from "./loudness"

/** A mean square of a wanted loudness. */
const powerOf = (lufs: number): number => exp10((lufs + 0.691) / 10)

const meanOf = (powers: readonly number[]): number => powers.reduce((sum, power) => sum + power, 0) / powers.length

const AT_GATE = powerOf(ABSOLUTE_GATE)

/** How many units in the last place the search for a mean square at a relative gate goes either way. */
const STEPS = 4000

/**
 * A mean square near `near` whose loudness is exactly the relative gate that it makes with `loud`, `under` below the
 * loudness of their mean; none where the search finds none.
 */
function atRelativeGate(loud: number, near: number, under: number): number | undefined {
  const bits = new DataView(new ArrayBuffer(8))
  bits.setFloat64(0, near)
  const middle = bits.getBigUint64(0)
  for (let step = -STEPS; step <= STEPS; step++) {
    bits.setBigUint64(0, middle + BigInt(step))
    const quiet = bits.getFloat64(0)
    if (loudnessOf(quiet) === loudnessOf(meanOf([loud, quiet])) - under) return quiet
  }
  return undefined
}

describe("the gates of the loudness", () => {
  test("the mean squares the gates are held to have the loudness asked for", () => {
    expect(loudnessOf(1)).toBe(-0.691)
    expect(loudnessOf(AT_GATE)).toBe(-70)
  })

  test("a block at the absolute gate is not above it", () => {
    const loud = powerOf(-20)
    const gated = integratedOf([AT_GATE, loud])
    expect(gated.above).toBe(1)
    expect(gated.integrated).toBe(loudnessOf(loud))
  })

  test("a window at the absolute gate is kept by the first gate of the range", () => {
    expect(rangeOf([AT_GATE, powerOf(-60)]).above).toBe(2)
  })

  test("a block under the relative gate is left out", () => {
    const powers = [powerOf(-20), powerOf(-20), powerOf(-35)]
    const gated = integratedOf(powers)
    expect(gated.gate).toBe(loudnessOf(meanOf(powers)) - 10)
    expect(gated.gate).toBeGreaterThan(-35)
    expect(gated.kept).toBe(2)
    expect(Math.abs(gated.integrated! - -20)).toBeLessThan(1e-12)
  })

  test("a block above the relative gate is kept", () => {
    const powers = [powerOf(-20), powerOf(-20), powerOf(-28)]
    const gated = integratedOf(powers)
    expect(gated.kept).toBe(3)
    expect(gated.integrated).toBe(loudnessOf(meanOf(powers)))
  })

  test("a block at the relative gate is not kept", () => {
    const loud = powerOf(-20)
    const quiet = atRelativeGate(loud, loud / 19, 10)
    expect(quiet).toBeDefined()
    const gated = integratedOf([loud, quiet!])
    expect(gated.above).toBe(2)
    expect(gated.kept).toBe(1)
    expect(gated.integrated).toBe(loudnessOf(loud))
  })

  test("a window at the relative gate of the range is kept", () => {
    const loud = powerOf(-20)
    const quiet = atRelativeGate(loud, loud / 199, 20)
    expect(quiet).toBeDefined()
    const range = rangeOf([loud, quiet!])
    expect(range.above).toBe(2)
    expect(range.kept).toBe(2)
    expect(range.range).toBe(loudnessOf(loud) - loudnessOf(quiet!))
  })

  test.each([
    ["no block", []],
    ["blocks of 0 alone", [0, 0, 0]],
    ["blocks under the gate alone", [powerOf(-80), powerOf(-71)]],
  ])("%s leave nothing", (_, powers) => {
    expect(integratedOf(powers)).toEqual({ above: 0, kept: 0 })
    expect(rangeOf(powers)).toEqual({ above: 0, kept: 0 })
  })
})

describe("the range", () => {
  // The places of `low` and `high` among the levels in order, counted from 1.
  test.each([
    [1, 1, 1, 1],
    [2, 1, 2, 1],
    [6, 2, 6, 1],
    [11, 2, 11, 1],
    [21, 3, 20, 1],
    [101, 11, 96, 0.1],
  ])("of %i windows lies between the entries %i and %i", (count, low, high, apart) => {
    const rising = Array.from({ length: count }, (_, at) => powerOf(-30 + at * apart))
    // 37 shares no factor with any of the counts, so every window is handed over once, out of order.
    const mixed = rising.map((_, at) => rising[(at * 37) % count]!)
    const range = rangeOf(mixed)
    expect(range.kept).toBe(count)
    expect(range.low).toBe(loudnessOf(rising[low - 1]!))
    expect(range.high).toBe(loudnessOf(rising[high - 1]!))
    expect(range.range).toBe(range.high! - range.low!)
  })

  const tenOf = (lufs: number): number[] => Array.from({ length: 10 }, () => powerOf(lufs))

  test("leaves out the windows under the relative gate", () => {
    const powers = [...tenOf(-20), ...tenOf(-45)]
    const range = rangeOf(powers)
    expect(Math.abs(range.gate! - (loudnessOf(meanOf(powers)) - 20))).toBeLessThan(1e-12)
    expect(range.kept).toBe(10)
    expect(range.range).toBe(0)
  })

  test("keeps the windows above the relative gate", () => {
    const range = rangeOf([...tenOf(-20), ...tenOf(-38)])
    expect(range.kept).toBe(20)
    expect(Math.abs(range.range! - 18)).toBeLessThan(1e-9)
  })
})
