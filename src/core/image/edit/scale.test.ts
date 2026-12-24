import { describe, expect, test } from "bun:test"
import { hexPixels, pictureOf } from "../../pixels/pixels.testing"
import { CASES, expectedPicture, sourcePicture } from "./edit.testing"
import { scaled } from "./scale"

/** An opaque gray pixel of a value below 256, as eight hexadecimal digits. */
const gray = (value: number) => `${value.toString(16).padStart(2, "0").repeat(3)}ff`

describe("a scaled picture", () => {
  test.each(CASES.scale.map((kept) => [kept.expected, kept] as const))("is %s", async (_, kept) => {
    expect(scaled(await sourcePicture(kept.source), kept.to, kept.rule, kept.window)).toEqual(expectedPicture(kept))
  })

  test("by the nearest pixel holds no new color, and a fully transparent pixel keeps its color", () => {
    const made = scaled(pictureOf(2, ["ff0000ff", "00ff0000"]), { width: 4, height: 1 }, "nearest")
    expect(hexPixels(made.data)).toEqual(["ff0000ff", "ff0000ff", "00ff0000", "00ff0000"])
  })

  test.each([
    [[1, 2, 2, 2], 2],
    [[1, 1, 2, 2], 2],
    [[1, 1, 1, 2], 1],
  ])("by the box, by 2, is the mean of the block %j with a half going up", (values, mean) => {
    const made = scaled(pictureOf(2, values.map(gray)), { width: 1, height: 1 }, "box")
    expect(hexPixels(made.data)).toEqual([gray(mean)])
  })

  test("weighs color by alpha, so a fully transparent color does not come into it", () => {
    const made = scaled(pictureOf(2, ["ff0000ff", "00ff0000"]), { width: 1, height: 1 }, "box")
    expect(hexPixels(made.data)).toEqual(["ff000080"])
  })

  test.each([
    ["nothing under it shows", ["12345600", "65432100", "12345600", "65432100"]],
    ["its alpha rounds to nothing", ["ffffff01", "65432100", "12345600", "65432100"]],
  ])("is four bytes of 0 at a pixel where %s", (_, pixels) => {
    const made = scaled(pictureOf(4, pixels), { width: 1, height: 1 }, "box")
    expect(hexPixels(made.data)).toEqual(["00000000"])
  })

  test("to its own size is itself, the color of a fully transparent pixel too", () => {
    const picture = pictureOf(2, ["ff000080", "00ff0000", "0000ffff", "12345601"])
    expect(scaled(picture, { width: 2, height: 2 }, "mitchell")).toEqual(picture)
  })

  test("holds what a cubic passes within 0 and 255", () => {
    const picture = pictureOf(4, [0, 0, 255, 255].map(gray))
    const made = scaled(picture, { width: 8, height: 1 }, "catmull_rom")
    expect(hexPixels(made.data)).toEqual([0, 0, 0, 52, 203, 255, 255, 255].map(gray))
  })
})
