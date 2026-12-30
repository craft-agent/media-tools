import { describe, expect, test } from "bun:test"
import { CASES } from "./edit.testing"
import { nearestOf, SCALE_RULES, weightsOf, type AxisWeights, type WeighingRule } from "./weights"

/** The rules that weigh pixels. */
const WEIGHING = SCALE_RULES.filter((rule): rule is WeighingRule => rule !== "nearest")

/** The weights listed for one pixel made. */
function listed({ count, weights, taps }: AxisWeights, made: number): number[] {
  return [...weights.subarray(made * taps, made * taps + count[made])]
}

/** The weights of one pixel made from the first that is not 0 to the last, with the pixel of the first. */
function weighing(axis: AxisWeights, made: number): { first: number; weights: number[] } {
  const all = listed(axis, made)
  let from = 0
  let to = all.length
  while (from < to && all[from] === 0) from++
  while (to > from && all[to - 1] === 0) to--
  return { first: axis.first[made] + from, weights: all.slice(from, to) }
}

describe("the weights of an axis", () => {
  test.each(CASES.weights.map((kept) => [`${kept.rule} ${kept.from} to ${kept.to} at ${kept.pixel}`, kept] as const))(
    "are those of %s",
    (_, { rule, from, to, pixel, first, weights, one }) => {
      const axis = weightsOf(rule, from, to, pixel, 1)
      expect({ ...weighing(axis, 0), one: axis.one }).toEqual({ first, weights, one })
    },
  )

  test.each(WEIGHING)("by %s take each pixel of its own place where the length is kept", (rule) => {
    const axis = weightsOf(rule, 5, 5, 2, 3)
    expect([[...axis.first], [...axis.count], [...axis.weights], axis.taps, axis.one]).toEqual([
      [2, 3, 4],
      [1, 1, 1],
      [1, 1, 1],
      1,
      1,
    ])
  })

  test.each(
    WEIGHING.flatMap((rule) =>
      [
        [32_767, 1],
        [1, 32_767],
        [32_767, 32_766],
      ].map(([from, to]) => [rule, from, to] as const),
    ),
  )("by %s from %i to %i add up to one for every pixel", (rule, from, to) => {
    const axis = weightsOf(rule, from, to)
    const off: number[] = []
    for (let made = 0; made < to; made++) {
      if (listed(axis, made).reduce((sum, weight) => sum + weight, 0) !== axis.one) off.push(made)
    }
    expect([axis.first.length, off]).toEqual([to, []])
  })

  test("by the triangle from 2 to 3 are halves in the middle and one pixel at each end", () => {
    const axis = weightsOf("triangle", 2, 3)
    expect([0, 1, 2].map((made) => weighing(axis, made).weights)).toEqual([[65_536], [32_768, 32_768], [65_536]])
  })

  test("by the box from 4 to 2 are two pixels each", () => {
    const axis = weightsOf("box", 4, 2)
    expect([listed(axis, 0), listed(axis, 1), axis.one]).toEqual([[2, 2], [2, 2], 4])
  })

  test("by the box from 2 to 4 are one pixel each", () => {
    const axis = weightsOf("box", 2, 4)
    expect([[...axis.first], [...axis.count], axis.taps]).toEqual([[0, 0, 1, 1], [1, 1, 1, 1], 1])
  })
})

describe("the nearest pixel", () => {
  test.each(CASES.nearest.map((kept) => [`${kept.from} to ${kept.to}`, kept] as const))(
    "is the one of %s",
    (_, { from, to, pixels }) => {
      expect(Array.from({ length: to }, (_, pixel) => nearestOf(from, to, pixel))).toEqual(pixels)
    },
  )
})
