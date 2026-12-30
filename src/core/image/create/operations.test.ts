import { describe, expect, test } from "bun:test"
import { MAX_IMAGE_PIXELS } from "../../pixels/limits"
import { operationsOf } from "./operations"
import type { ImageCreateInput } from "./schemas"

/** The operations as a call lists them. */
type Given = NonNullable<ImageCreateInput["operations"]>

/** What `operationsOf` refuses operations with. */
function refused(given: Given): unknown {
  try {
    operationsOf(given)
  } catch (error) {
    return error
  }
  throw new Error("Nothing was refused.")
}

/** A box a crop keeps. */
const BOX = { x: 0, y: 0, width: 2, height: 2 } as const

/** The canvas and the place of the fits. */
const CANVAS = { width: 4, height: 4, place: "middle" } as const

/** A fit of each way, with every field its way needs. */
const CONTAIN = { op: "fit", mode: "contain", ...CANVAS, fill: "transparent", rule: "box" } as const
const COVER = { op: "fit", mode: "cover", ...CANVAS, rule: "box" } as const
const PAD = { op: "fit", mode: "pad", ...CANVAS, fill: "transparent" } as const

describe("an operation that cannot be executed", () => {
  test.each<[given: Given[number], argument: string, said: string]>([
    [{ op: "crop" }, "x", "(crop) needs `x`."],
    [{ op: "crop", x: 0 }, "y", "(crop) needs `y`."],
    [{ op: "crop", x: 0, y: 0 }, "width", "(crop) needs `width`."],
    [{ op: "crop", x: 0, y: 0, width: 1 }, "height", "(crop) needs `height`."],
    [{ op: "flatten" }, "color", "(flatten) needs `color`."],
    [{ op: "fit" }, "width", "(fit) needs `width`."],
    [{ op: "fit", width: 4 }, "height", "(fit) needs `height`."],
    [{ op: "fit", width: 4, height: 4 }, "mode", "(fit) needs `mode`."],
    [{ op: "fit", width: 4, height: 4, mode: "pad" }, "place", "(fit) needs `place`."],
    [{ op: "fit", ...CANVAS, mode: "contain", rule: "box" }, "fill", "(fit) needs `fill` where its mode is `contain`."],
    [
      { op: "fit", ...CANVAS, mode: "contain", fill: "#000000" },
      "rule",
      "(fit) needs `rule` where its mode is `contain`.",
    ],
    [{ op: "fit", ...CANVAS, mode: "cover" }, "rule", "(fit) needs `rule` where its mode is `cover`."],
    [{ op: "fit", ...CANVAS, mode: "pad" }, "fill", "(fit) needs `fill` where its mode is `pad`."],
    [{ op: "turn", x: 0 }, "x", "(turn) takes no `x`."],
    [{ op: "crop", ...BOX, rule: "box" }, "rule", "(crop) takes no `rule`."],
    [{ op: "crop", ...BOX, color: "#000000", rule: "box" }, "rule", "(crop) takes no `rule`."],
    [{ op: "trim", color: "#000000" }, "color", "(trim) takes no `color`."],
    [{ op: "flatten", color: "#000000", width: 1 }, "width", "(flatten) takes no `width`."],
    [{ op: "flatten", color: "#000000", tolerance: 0 }, "tolerance", "(flatten) takes no `tolerance`."],
    [{ op: "remove", by: "key" }, "color", "(remove) needs `color`."],
    [{ op: "remove", color: "#000000" }, "by", "(remove) needs `by`."],
    [{ op: "remove", color: "#000000", by: "key", rule: "box" }, "rule", "(remove) takes no `rule`."],
    [{ op: "trim", by: "flood" }, "by", "(trim) takes no `by`."],
    [{ ...CONTAIN, tolerance: 1 }, "tolerance", "(fit) takes no `tolerance`."],
    [{ ...CONTAIN, x: 0 }, "x", "(fit) takes no `x`."],
    [{ ...CONTAIN, alpha_at_least: 1 }, "alpha_at_least", "(fit) takes no `alpha_at_least`."],
    [{ ...PAD, color: "#000000" }, "color", "(fit) takes no `color`."],
    [{ ...COVER, fill: "transparent" }, "fill", "(fit) takes no `fill` where its mode is `cover`."],
    [{ ...PAD, rule: "box" }, "rule", "(fit) takes no `rule` where its mode is `pad`."],
  ])("is %j, refused for its `%s`", (given, argument, said) => {
    expect(refused([{ op: "trim" }, given])).toMatchObject({
      code: "invalid_argument",
      message: `Operation 2 ${said}`,
      details: { operation: 2, argument },
    })
  })

  test("is a canvas of more pixels than an image holds", () => {
    const fit = { ...PAD, width: 8_000, height: 6_001 }
    expect(refused([{ op: "trim" }, fit])).toMatchObject({
      code: "invalid_argument",
      message: "Operation 2 (fit) asks for a canvas of more than 48,000,000 pixels, the most an image holds.",
      details: { operation: 2, limit_pixels: MAX_IMAGE_PIXELS },
    })
    expect(operationsOf([{ ...PAD, width: 8_000, height: 6_000 }])).toHaveLength(1)
  })

  test("is a second turn", () => {
    const given: Given = [{ op: "turn" }, { op: "trim" }, { op: "trim" }, { op: "turn" }]
    expect(refused(given)).toMatchObject({
      code: "invalid_argument",
      message:
        "Operation 4 (turn) is the second turn of the call: a picture is turned by the orientation its file gives once.",
      details: { operation: 4 },
    })
  })
})

describe("the operations of a call as they are executed", () => {
  test("have what a call left out filled in, their colors in lowercase and their keys in one order", () => {
    const operations = operationsOf([
      { op: "trim" },
      { ...CONTAIN, fill: "#AbCdEf" },
      { ...PAD, fill: "transparent" },
      { ...COVER },
      { op: "flatten", color: "#FFAA00" },
      { by: "flood", color: "#AbCdEf", op: "remove" },
      { by: "key", tolerance: 7, color: "#000000", op: "remove" },
    ])
    expect(operations).toEqual([
      { op: "trim", alpha_at_least: 1 },
      { op: "fit", mode: "contain", width: 4, height: 4, place: "middle", fill: "#abcdef", rule: "box" },
      { op: "fit", mode: "pad", width: 4, height: 4, place: "middle", fill: "transparent" },
      { op: "fit", mode: "cover", width: 4, height: 4, place: "middle", rule: "box" },
      { op: "flatten", color: "#ffaa00" },
      { op: "remove", color: "#abcdef", tolerance: 0, by: "flood" },
      { op: "remove", color: "#000000", tolerance: 7, by: "key" },
    ])
    expect(Object.keys(operations[1]!)).toEqual(["op", "mode", "width", "height", "place", "fill", "rule"])
    expect(Object.keys(operations[5]!)).toEqual(["op", "color", "tolerance", "by"])
    expect(operationsOf(undefined)).toEqual([])
  })
})
