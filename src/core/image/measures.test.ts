import { describe, expect, test } from "bun:test"
import { Buffer } from "node:buffer"
import { pictureOf } from "../pixels/pixels.testing"
import { fitResult, type Cut } from "../result"
import { colorLists, measureColors } from "./measures"
import type { ImageReadInput } from "./schemas"

/** Six opaque pixels of five colors, the first of them twice. */
const PICTURE = pictureOf(3, ["101010ff", "101010ff", "202020ff", "303030ff", "404040ff", "505050ff"])

/** A call that asks for what is left of two colors every pixel is within 255 levels of. */
const ARGS: ImageReadInput = {
  method: "measure",
  path: "picture.png",
  key_colors: [
    { hex: "#000000", tolerance: 255 },
    { hex: "#ffffff", tolerance: 255 },
  ],
}

describe("the lists of a measure of colors that can be cut", () => {
  test("are the colors, and the places of each key color under one name", () => {
    const measures = measureColors(PICTURE, ARGS, 50, {})
    expect(colorLists(measures).map(({ name, entries }) => [name, entries.length])).toEqual([
      ["colors.list", 5],
      ["key_colors.first", 6],
      ["key_colors.first", 6],
    ])
    expect(colorLists(measureColors(PICTURE, { method: "measure", path: "picture.png" }, 50, {}))).toHaveLength(1)
  })

  test("are the lists the measures hold, so that what is cut of one is cut of the result", () => {
    const counts: Cut = {}
    const measures = measureColors(PICTURE, ARGS, 4, counts)
    // The limit left out one color, and two places of each key color.
    expect(counts).toEqual({ "colors.list": 1, "key_colors.first": 4 })
    const whole = Buffer.byteLength(JSON.stringify(measures))
    fitResult(measures, colorLists(measures), counts, whole - 1)
    expect(Buffer.byteLength(JSON.stringify(measures))).toBeLessThan(whole)
    const [colors, ...places] = colorLists(measures).map(({ entries }) => entries.length)
    expect(measures.colors!.list).toHaveLength(colors!)
    expect(measures.key_colors!.map(({ first }) => first.length)).toEqual(places)
    // What the bytes took adds to what the limit took, under the same names.
    expect((counts["colors.list"] ?? 0) + colors!).toBe(5)
    expect((counts["key_colors.first"] ?? 0) + places.reduce((sum, given) => sum + given, 0)).toBe(12)
  })
})
