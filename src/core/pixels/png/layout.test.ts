import { describe, expect, test } from "bun:test"
import { Buffer } from "node:buffer"
import { bytesOf } from "../../file/file.testing"
import { pictureOf } from "../pixels.testing"
import { OPAQUE } from "../rgba"
import { pngLayoutOf } from "./layout"
import { BITS_PER_BYTE, BYTE_MASK } from "./passes"

/** The opaque color of this number, another for each below 65,536. */
const color = (number: number) => Buffer.from([number & BYTE_MASK, number >> BITS_PER_BYTE, 0, OPAQUE]).toString("hex")

/** `count` opaque colors, each another. */
const colors = (count: number) => Array.from({ length: count }, (_, number) => color(number))

/** A picture `width` pixels wide of the colors these numbers name. */
const numbered = (width: number, numbers: number[]) => pictureOf(width, numbers.map(color))

describe("the layout of a picture of no more colors than a palette holds", () => {
  test("lists the colors that are not opaque first, each group as the picture first holds them", () => {
    const [red, green, blue, clear] = ["ff0000ff", "00ff0080", "0000ffff", "11223300"]
    expect(pngLayoutOf(pictureOf(3, [red, green, blue, red, clear, green]))).toEqual({
      color: "palette",
      bits: 2,
      rowLength: 1,
      rows: bytesOf(0x8c, 0x90),
      palette: bytesOf(0, 0xff, 0, 0x11, 0x22, 0x33, 0xff, 0, 0, 0, 0, 0xff),
      transparency: bytesOf(0x80, 0),
    })
  })

  test("has no transparency where every color is opaque", () => {
    expect(pngLayoutOf(numbered(2, [1, 2])).transparency).toBeUndefined()
  })

  test.each([
    [
      "one red, green and blue under two alphas",
      ["0a0b0cff", "0a0b0c80"],
      [0x0a, 0x0b, 0x0c, 0x0a, 0x0b, 0x0c],
      [0x80],
    ],
    ["two pixels that hide nothing and store two colors", ["ff000000", "00ff0000"], [0xff, 0, 0, 0, 0xff, 0], [0, 0]],
  ])("holds as two colors %s", (_, pixels, palette, transparency) => {
    const layout = pngLayoutOf(pictureOf(2, pixels))
    expect([layout.palette, layout.transparency]).toEqual([bytesOf(palette), bytesOf(transparency)])
  })

  test.each([
    [1, 1],
    [2, 1],
    [3, 2],
    [4, 2],
    [5, 4],
    [16, 4],
    [17, 8],
    [256, 8],
  ])("takes for %i colors %i bits of an index", (count, bits) => {
    const layout = pngLayoutOf(pictureOf(count, colors(count)))
    expect([layout.color, layout.bits, layout.rowLength]).toEqual(["palette", bits, Math.ceil((count * bits) / 8)])
    expect(layout.palette).toHaveLength(count * 3)
  })

  test.each([
    [1, 9, [0, 1, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0], [0x69, 0x80, 0xff, 0x00]],
    [2, 5, [0, 1, 2, 3, 1, 3, 3, 0, 0, 2], [0x1b, 0x40, 0xf0, 0x80]],
    [4, 3, [0, 1, 2, 3, 4, 0], [0x01, 0x20, 0x34, 0x00]],
  ])(
    "packs indexes of %i bits from the highest of each byte, a row to a byte of its own",
    (bits, width, held, rows) => {
      const layout = pngLayoutOf(numbered(width, held))
      expect([layout.bits, layout.rows]).toEqual([bits, bytesOf(rows)])
    },
  )

  test("takes a palette for as many colors as one holds", () => {
    expect(pngLayoutOf(pictureOf(256, colors(256))).color).toBe("palette")
  })
})

describe("the layout of a picture of more colors than a palette holds", () => {
  test("is red, green and blue without alpha where every pixel is opaque", () => {
    const picture = pictureOf(257, colors(257))
    const layout = pngLayoutOf(picture)
    expect([layout.color, layout.bits, layout.rowLength]).toEqual(["rgb", 8, 771])
    expect([layout.palette, layout.transparency]).toEqual([undefined, undefined])
    expect(layout.rows).toEqual(picture.data.filter((_, index) => index % 4 !== 3))
  })

  test.each([
    ["among the colors a palette would hold", 5],
    ["at the color a palette has no room for", 256],
    ["after that color", 299],
  ])("is the pixels as they are where one is not opaque %s", (_, at) => {
    const picture = pictureOf(300, colors(300))
    picture.data[at * 4 + 3] = 254
    const layout = pngLayoutOf(picture)
    expect([layout.color, layout.bits, layout.rowLength]).toEqual(["rgba", 8, 1200])
    expect(layout.rows).toBe(picture.data)
  })
})
