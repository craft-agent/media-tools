import { describe, expect, test } from "bun:test"
import { COLOR_COUNT, HEX_COLOR, channelsOf, distanceOf, hexOf, parseHex, rgbOf } from "./hex"

describe("a color as it is written", () => {
  test("is a # and six hexadecimal digits, in either case", () => {
    for (const hex of ["#000000", "#ffffff", "#C85028", "#c85028", "#0aF9b3"]) expect(HEX_COLOR.test(hex)).toBe(true)
    for (const hex of ["c85028", "#c8502", "#c850288", "#c8502g", "#fff", " #c85028", "#c85028 ", "#c8 028", ""]) {
      expect([hex, HEX_COLOR.test(hex)]).toEqual([hex, false])
    }
  })

  test("names its red, its green and its blue, in that order", () => {
    expect(channelsOf(parseHex("#c85028"))).toEqual([200, 80, 40])
    expect(parseHex("#C85028")).toBe(parseHex("#c85028"))
    expect(parseHex("#000001")).toBe(1)
    expect(parseHex("#ffffff")).toBe(COLOR_COUNT - 1)
  })

  test("is written in lowercase, with every digit", () => {
    expect(hexOf(rgbOf(200, 80, 40))).toBe("#c85028")
    expect(hexOf(rgbOf(0, 0, 0))).toBe("#000000")
    expect(hexOf(rgbOf(0, 10, 255))).toBe("#000aff")
    expect(hexOf(parseHex("#0AF9B3"))).toBe("#0af9b3")
  })

  test("is one number for its three channels, and comes apart again", () => {
    const colors: [red: number, green: number, blue: number][] = [
      [0, 0, 0],
      [255, 255, 255],
      [1, 2, 3],
      [255, 0, 128],
    ]
    for (const [red, green, blue] of colors) expect(channelsOf(rgbOf(red, green, blue))).toEqual([red, green, blue])
    expect(rgbOf(1, 0, 0) > rgbOf(0, 255, 255)).toBe(true)
  })
})

describe("how far two colors are apart", () => {
  test("is the largest difference of a channel", () => {
    expect(distanceOf(parseHex("#c85028"), parseHex("#c85028"))).toBe(0)
    expect(distanceOf(parseHex("#c85028"), parseHex("#c85034"))).toBe(12)
    expect(distanceOf(parseHex("#000000"), parseHex("#ffffff"))).toBe(255)
    expect(distanceOf(parseHex("#0a141e"), parseHex("#14140a"))).toBe(20)
    expect(distanceOf(parseHex("#14140a"), parseHex("#0a141e"))).toBe(20)
  })
})
