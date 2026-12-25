import { describe, expect, test } from "bun:test"
import { bessel, KERNEL_CUTOFF, kernelAt, rowsOf, type Rows } from "./kernel"

/** The coefficients of the row of phase `p`. */
const rowOf = ({ taps, rows }: Rows, p: number) => Array.from(rows.subarray(p * 2 * taps, (p + 1) * 2 * taps))

/** How far from 1 the row that adds up farthest from it does. */
const farthestSum = (made: Rows) =>
  Math.max(
    ...Array.from({ length: made.phases + 1 }, (_, p) =>
      Math.abs(rowOf(made, p).reduce((sum, value) => sum + value) - 1),
    ),
  )

describe("the Bessel function", () => {
  test("is 1 at 0", () => {
    expect(bessel(0)).toBe(1)
  })

  test.each([
    [10, 2815.716628466254, 12],
    [10.5, 4527.441714638888, 15],
    [1, 1.2660658777520084, 15],
  ])("of %d is %d, to %d digits", (z, expected, digits) => {
    expect(bessel(z).toPrecision(digits)).toBe(expected.toPrecision(digits))
  })
})

describe("the kernel", () => {
  test("is its cutoff at its middle", () => {
    expect(kernelAt(0)).toBe(KERNEL_CUTOFF)
  })

  test.each([64, 64.5, 1000])("is 0 at %d samples", (u) => {
    expect(kernelAt(u)).toBe(0)
  })

  // The largest from there on is 8.4e-6 of the peak.
  test("is under 1e-4 of its peak from 60 samples on", () => {
    const far = Array.from({ length: 4 * 1024 }, (_, at) => Math.abs(kernelAt(60 + at / 1024)))
    expect(Math.max(...far)).toBeLessThan(1e-4 * kernelAt(0))
  })
})

describe("the rows of the kernel", () => {
  test("of no stretch are 1,025 rows of 128, with the middle at entry 63 of the first", () => {
    const made = rowsOf(1)
    expect(made).toMatchObject({ taps: 64, phases: 1024 })
    expect(made.rows).toHaveLength(1025 * 128)
    expect(made.rows[63]).toBe(kernelAt(0))
  })

  test("of the last phase are those of the first, moved one place", () => {
    const made = rowsOf(1)
    expect(rowOf(made, made.phases)).toEqual([0, ...rowOf(made, 0).slice(0, -1)])
  })

  // The farthest sum is 1.6e-6 from 1.
  test("each add up to 1", () => {
    expect(farthestSum(rowsOf(1))).toBeLessThan(1e-5)
  })

  test("of a stretch of 2 hold half the kernel at half the distance", () => {
    const made = rowsOf(2)
    expect(made).toMatchObject({ taps: 128, phases: 512 })
    expect(made.rows).toHaveLength(513 * 256)
    const expected = Array.from(made.rows, (_, at) => {
      const [p, j] = [Math.floor(at / 256), at % 256]
      return kernelAt(Math.abs((j - 127 - p / 512) / 2)) / 2
    })
    expect(Array.from(made.rows)).toEqual(expected)
  })

  test.each([
    [6, 384, 171],
    [1.0594630943592953, 68, 967],
  ])("of a stretch of %d reach %d samples in %d phases", (stretch, taps, phases) => {
    const made = rowsOf(stretch)
    expect(made).toMatchObject({ taps, phases })
    expect(made.rows).toHaveLength((phases + 1) * 2 * taps)
  })

  test("are kept for the stretch last asked for", () => {
    const made = rowsOf(3)
    expect(rowsOf(3).rows).toBe(made.rows)
    rowsOf(1)
    expect(rowsOf(3).rows).not.toBe(made.rows)
  })
})
