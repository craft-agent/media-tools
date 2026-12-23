import { describe, expect, test } from "bun:test"
import { numbersFrom, pictureOf } from "../pixels/pixels.testing"
import { COLOR_COUNT, distanceOf, rgbOf, type Rgb } from "./hex"
import { distancesOf, measurePalette } from "./palette"

/** The eight corners of the cube of colors, where a distance is cut off by the cube's sides. */
const CORNERS: readonly Rgb[] = [0x000000, 0x0000ff, 0x00ff00, 0x00ffff, 0xff0000, 0xff00ff, 0xffff00, 0xffffff]

describe("the distance of a color from a palette", () => {
  test.each([1, 2, 5, 64, 256])("is the least over a palette of %i colors, taken one by one", (size) => {
    const next = numbersFrom(size)
    const palette = Array.from({ length: size }, () => next() % COLOR_COUNT)
    const colors = [...CORNERS, ...palette, ...Array.from({ length: 20_000 }, () => next() % COLOR_COUNT)]
    const walked = colors.map((color) => Math.min(...palette.map((one) => distanceOf(color, one))))
    expect(distancesOf(palette, colors)).toEqual(walked)
  })

  test("is cut off by no side of the cube: a palette of one corner is as far from the others as they are", () => {
    for (const corner of CORNERS) {
      expect(distancesOf([corner], [...CORNERS])).toEqual(CORNERS.map((other) => distanceOf(corner, other)))
    }
  })

  test("is 0 for a color of the palette, and 1 for each of the 26 colors beside one", () => {
    const beside: Rgb[] = []
    for (const red of [99, 100, 101]) {
      for (const green of [149, 150, 151]) for (const blue of [199, 200, 201]) beside.push(rgbOf(red, green, blue))
    }
    const distances = distancesOf([rgbOf(100, 150, 200)], beside)
    expect(distances.filter((distance) => distance === 0)).toHaveLength(1)
    expect(distances.filter((distance) => distance === 1)).toHaveLength(26)
  })
})

describe("a picture held against a palette", () => {
  test("has each color's distance from the nearest color of it", () => {
    // 9, 3 and 1 levels from the second color at the most, and far from the first.
    const picture = pictureOf(1, ["6d6765ff"])
    expect(measurePalette(picture, [0x000000, 0x646464], 0)).toEqual({
      opaque: 1,
      partial: 0,
      largest: { distance: 9, x: 0, y: 0, rgb: 0x6d6765 },
    })
  })

  test.each([
    ["red", "676464ff", "686464ff"],
    ["green", "646164ff", "646064ff"],
    ["blue", "646467ff", "646468ff"],
  ])("has a pixel on it at the tolerance and off it one level past, in %s", (_channel, at, past) => {
    expect(measurePalette(pictureOf(1, [at]), [0x646464], 3)).toMatchObject({ opaque: 0, largest: { distance: 3 } })
    expect(measurePalette(pictureOf(1, [past]), [0x646464], 3)).toMatchObject({ opaque: 1, largest: { distance: 4 } })
  })

  test("counts the opaque pixels off it and the partly transparent ones apart, each time a color is met", () => {
    const picture = pictureOf(3, ["ff0000ff", "ff0000fe", "ff0000ff", "ff000001", "000000ff", "00000080"])
    expect(measurePalette(picture, [0x000000], 0)).toMatchObject({ opaque: 2, partial: 2 })
  })

  test("gives the first pixel that is furthest off, row by row", () => {
    const picture = pictureOf(2, ["000000ff", "050000ff", "000900ff", "090000ff", "000009ff", "000000ff"])
    expect(measurePalette(picture, [0x000000], 0)).toEqual({
      opaque: 4,
      partial: 0,
      largest: { distance: 9, x: 0, y: 1, rgb: 0x000900 },
    })
  })

  test("gives the first pixel that shows, at a distance of 0, where every pixel is on it", () => {
    const picture = pictureOf(2, ["ff000000", "ff000000", "00000000", "102030ff", "102030ff", "102030ff"])
    expect(measurePalette(picture, [0x102030], 0)).toEqual({
      opaque: 0,
      partial: 0,
      largest: { distance: 0, x: 1, y: 1, rgb: 0x102030 },
    })
  })

  test("counts no fully transparent pixel, whatever its color", () => {
    const picture = pictureOf(2, ["ff000000", "010000ff"])
    expect(measurePalette(picture, [0x000000], 0)).toEqual({
      opaque: 1,
      partial: 0,
      largest: { distance: 1, x: 1, y: 0, rgb: 0x010000 },
    })
  })

  test("has no largest distance where no pixel shows", () => {
    expect(measurePalette(pictureOf(2, ["ff000000", "00000000"]), [0x000000], 0)).toEqual({ opaque: 0, partial: 0 })
  })

  test("is held against every one of 256 colors", () => {
    const grays = Array.from({ length: 256 }, (_, level) => rgbOf(level, level, level))
    // White matches the last color alone, and the second pixel is two levels from the nearest gray.
    const picture = pictureOf(2, ["ffffffff", "0a0a0dff"])
    expect(measurePalette(picture, grays, 0)).toEqual({
      opaque: 1,
      partial: 0,
      largest: { distance: 2, x: 1, y: 0, rgb: 0x0a0a0d },
    })
  })

  test("is at most 255 levels from a color", () => {
    expect(measurePalette(pictureOf(1, ["ffffffff"]), [0x000000], 254)).toMatchObject({
      opaque: 1,
      largest: { distance: 255 },
    })
    expect(measurePalette(pictureOf(1, ["ffffffff"]), [0x000000], 255).opaque).toBe(0)
  })
})
