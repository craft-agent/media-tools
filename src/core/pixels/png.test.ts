import { describe, expect, test } from "bun:test"
import { fixture as headerFixture } from "../file/file.testing"
import { sourceOfBytes } from "../file/source"
import { expected, fixture, FIXTURES, hexPixels } from "./pixels.testing"
import { readPngPixels } from "./png"

const read = (bytes: Uint8Array) => readPngPixels(sourceOfBytes(bytes))

/** What the start of a fixture's name says of how it stores a pixel. */
const COLORS = { gray: "gray", graya: "gray_alpha", rgb: "rgb", rgba: "rgba", pal: "palette" } as const

/** The pixels there are among those of a picture, each as eight hexadecimal digits. */
const colorsOf = (data: Uint8Array) => [...new Set(hexPixels(data))]

describe("the pixels of a PNG", () => {
  test("are held against every fixture there is", () => {
    expect(FIXTURES).toHaveLength(34)
  })

  test.each(FIXTURES)("are those the specification gives of %s", async (name) => {
    const [, color, bits] = /^([a-z]+)(\d+)/.exec(name)!
    const [, width, height] = /-(\d+)x(\d+)\.png$/.exec(name) ?? [undefined, "9", "7"]
    const pixels = await read(fixture(name))
    expect([pixels.width, pixels.height]).toEqual([Number(width), Number(height)])
    expect(pixels.data).toEqual(expected(name))
    expect(pixels.stored).toEqual({
      bits: Number(bits),
      color: COLORS[color as keyof typeof COLORS],
      interlaced: name.includes("interlaced"),
    })
    expect(pixels.upperByte).toBe(name.includes("16"))
    expect([pixels.animated, pixels.frames]).toEqual([false, 1])
  })

  test("are read with no change to the bytes of the file, whose picture data lies in several chunks", async () => {
    const file = fixture("rgba8-split.png")
    const source = sourceOfBytes(file)
    expect((await readPngPixels(source)).data).toEqual(expected("rgba8-split.png"))
    expect(await source.read(0, file.length)).toEqual(fixture("rgba8-split.png"))
  })

  test("are those of the still picture of an animated PNG", async () => {
    for (const [name, frames] of [
      ["animated.png", 3],
      ["fallback.png", 1],
    ] as const) {
      const pixels = await read(headerFixture(name))
      expect([pixels.width, pixels.height, pixels.animated, pixels.frames]).toEqual([20, 12, true, frames])
      expect(colorsOf(pixels.data)).toEqual(["ff0000ff"])
    }
  })

  test.each([
    ["rgb-trns.png", "00ff0000", false],
    ["palette-trns.png", "ff000000", false],
    ["palette.png", "0000ffff", false],
    ["rgb.png", "00ff00ff", false],
    ["interlaced.png", "204060ff", false],
    ["gray16.png", "808080ff", true],
    ["graya16.png", "80808040", true],
  ])("are one color all over %s", async (name, color, upperByte) => {
    const pixels = await read(headerFixture(name))
    expect([pixels.width, pixels.height, pixels.upperByte]).toEqual([20, 12, upperByte])
    expect(colorsOf(pixels.data)).toEqual([color])
  })
})
