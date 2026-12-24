import { describe, expect, test } from "bun:test"
import type { Rgba } from "../../pixels/rgba"
import { parseHex } from "../hex"
import { cropped, trimmed } from "./crop"
import { CASES, sourcePicture } from "./edit.testing"
import { fitted } from "./fit"
import { flattened } from "./flatten"
import { removed } from "./remove"
import { scaled } from "./scale"
import { shown } from "./turn"

/** The size of a picture. */
const sizeOf = ({ width, height }: Rgba) => ({ width, height })

/** Each operation on a picture, by what it is. */
const OPERATIONS: readonly (readonly [string, (pixels: Rgba) => unknown])[] = [
  ["a scaling by the nearest pixel", (pixels) => scaled(pixels, { width: 5, height: 4 }, "nearest")],
  ["a scaling by a cubic", (pixels) => scaled(pixels, { width: 20, height: 7 }, "mitchell")],
  ["a scaling to its own size", (pixels) => scaled(pixels, sizeOf(pixels), "box")],
  [
    "a fit by containing",
    (pixels) =>
      fitted(pixels, {
        mode: "contain",
        canvas: { width: 8, height: 8 },
        place: "middle",
        fill: parseHex("#102030"),
        rule: "triangle",
      }),
  ],
  [
    "a fit by covering",
    (pixels) => fitted(pixels, { mode: "cover", canvas: { width: 4, height: 9 }, place: "left", rule: "box" }),
  ],
  [
    "a fit by padding",
    (pixels) =>
      fitted(pixels, { mode: "pad", canvas: { width: 20, height: 20 }, place: "bottom_right", fill: "transparent" }),
  ],
  [
    "a fit by padding into a canvas of its own size",
    (pixels) => fitted(pixels, { mode: "pad", canvas: sizeOf(pixels), place: "middle", fill: "transparent" }),
  ],
  ["a turn", (pixels) => shown(pixels, { mirror: true, turn: 90 })],
  ["a turn by nothing", (pixels) => shown(pixels, { mirror: false, turn: 0 })],
  ["a crop", (pixels) => cropped(pixels, { x: 1, y: 1, width: 3, height: 2 })],
  ["a trim", (pixels) => trimmed(pixels)],
  ["flattening", (pixels) => flattened(pixels, parseHex("#ffffff"))],
  ["a removal", (pixels) => removed(pixels, { color: parseHex("#000000"), tolerance: 255, by: "key" })],
]

describe("an operation on pixels", () => {
  test.each(OPERATIONS)("writes nothing to the picture it is given: %s", async (_, operate) => {
    const picture = await sourcePicture("cutout")
    const before = picture.data.slice()
    operate(picture)
    expect(picture.data).toEqual(before)
  })

  test("gives back the picture itself where it is padded into a canvas of its own size", async () => {
    const picture = await sourcePicture("cutout")
    const padded = fitted(picture, { mode: "pad", canvas: sizeOf(picture), place: "middle", fill: "transparent" })
    expect(padded.pixels).toBe(picture)
  })

  test("gives a copy where a picture is turned by nothing", async () => {
    const picture = await sourcePicture("cutout")
    const turned = shown(picture, { mirror: false, turn: 0 })
    expect(turned.data).toEqual(picture.data)
    expect(turned.data).not.toBe(picture.data)
  })
})

describe("the pictures the operations are held to", () => {
  test.each(Object.entries(CASES.sources))("have the size their cases give: %s", async (name, size) => {
    expect(sizeOf(await sourcePicture(name))).toEqual(size)
  })
})
