import { describe, expect, test } from "bun:test"
import { finestUnder } from "./search"

/** Searches a range under a cap, with a file of each value that takes the bytes `bytesOf` gives. */
async function search(coarsest: number, finest: number, cap: number, bytesOf: (value: number) => number) {
  const { taken, tried } = await finestUnder({ coarsest, finest }, cap, async (value) => ({
    size: bytesOf(value),
    file: `file of ${value}`,
  }))
  return { taken, values: tried.map(({ value }) => value), tried }
}

/** Bytes that grow with a quality: 10 for each step, from 1,000. */
const growing = (quality: number) => 1_000 + 10 * quality

/** Bytes that shrink with a quantizer: 10 for each step, from 1,000. */
const shrinking = (quantizer: number) => 1_000 - 10 * quantizer

describe("the finest value found to meet a cap", () => {
  test("is the finest of the range where its file meets the cap, tried alone", async () => {
    const found = await search(0, 100, 2_000, growing)
    expect(found.taken).toEqual({ value: 100, size: 2_000, file: "file of 100" })
    expect(found.tried).toEqual([{ value: 100, size: 2_000 }])
  })

  test.each<[said: string, bytesOf: (value: number) => number, value: number]>([
    ["the coarsest, whose file is the smaller", growing, 0],
    ["the finest, whose file is the smaller", (value) => 2_000 - 10 * value, 100],
    ["the finest, where the two are of one size", () => 1_500, 100],
  ])("is %s, where no file meets the cap", async (_, bytesOf, value) => {
    const found = await search(0, 100, 999, bytesOf)
    expect(found.taken).toEqual({ value, size: bytesOf(value), file: `file of ${value}` })
    expect(found.values).toEqual([100, 0])
  })

  test.each<[cap: number, taken: number, values: number[]]>([
    [1_000, 0, [100, 0, 50, 25, 12, 6, 3, 1]],
    [1_010, 1, [100, 0, 50, 25, 12, 6, 3, 1, 2]],
    [1_500, 50, [100, 0, 50, 75, 62, 56, 53, 51]],
    [1_990, 99, [100, 0, 50, 75, 87, 93, 96, 98, 99]],
  ])("is found by halving under a cap of %d", async (cap, taken, values) => {
    const found = await search(0, 100, cap, growing)
    expect(found.values).toEqual(values)
    expect(found.taken).toEqual({ value: taken, size: growing(taken), file: `file of ${taken}` })
  })

  test("is found under every cap in nine tries at most, each value once", async () => {
    for (let cap = 990; cap <= 2_010; cap++) {
      const found = await search(0, 100, cap, growing)
      const taken = cap >= 2_000 ? 100 : Math.max(0, Math.floor((cap - 1_000) / 10))
      expect([cap, found.taken.value]).toEqual([cap, taken])
      expect(found.values.length).toBeLessThanOrEqual(9)
      expect(new Set(found.values).size).toBe(found.values.length)
    }
  })

  test("is found where the coarsest is the larger number, the coarser of two middles first", async () => {
    const found = await search(31, 2, 800, shrinking)
    expect(found.values).toEqual([2, 31, 17, 24, 21, 19, 20])
    expect(found.taken).toEqual({ value: 20, size: 800, file: "file of 20" })
  })

  test("is the one value of a range of one, whether it meets the cap or not", async () => {
    for (const cap of [1_000, 2_000]) {
      const found = await search(50, 50, cap, growing)
      expect(found.values).toEqual([50])
      expect(found.taken.value).toBe(50)
    }
  })

  test("is one of the two of a range of two", async () => {
    expect((await search(10, 11, 1_110, growing)).values).toEqual([11])
    const found = await search(10, 11, 1_105, growing)
    expect(found.values).toEqual([11, 10])
    expect(found.taken.value).toBe(10)
  })

  test("meets the cap where the bytes do not grow with the quality", async () => {
    const found = await search(0, 100, 600, (quality) => (quality === 0 ? 100 : quality % 2 === 0 ? 2_000 : 500))
    expect(found.values).toEqual([100, 0, 50, 25, 37, 43, 46, 44])
    expect(found.taken).toEqual({ value: 43, size: 500, file: "file of 43" })
  })
})
