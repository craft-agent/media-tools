import { describe, expect, test } from "bun:test"
import { pictureOf } from "../pixels/pixels.testing"
import { RGBA_BYTES } from "../pixels/rgba"
import { countColors } from "./colors"

describe("the colors of a picture", () => {
  test("are each exact color with its pixels, the most common first", () => {
    const picture = pictureOf(3, ["c85028ff", "c85029ff", "c85028ff", "000000ff", "c85029ff", "c85028ff"])
    expect(countColors(picture, 50)).toEqual({
      distinct: 3,
      list: [
        { rgb: 0xc85028, pixels: 3 },
        { rgb: 0xc85029, pixels: 2 },
        { rgb: 0x000000, pixels: 1 },
      ],
    })
  })

  test("are counted past what 16 bits hold", () => {
    // 300 by 300 opaque pixels of one color.
    const data = new Uint8Array(300 * 300 * RGBA_BYTES)
    for (let at = 0; at < data.length; at += RGBA_BYTES) data.set([0x10, 0x20, 0x30, 0xff], at)
    expect(countColors({ width: 300, height: 300, data }, 50)).toEqual({
      distinct: 1,
      list: [{ rgb: 0x102030, pixels: 90_000 }],
    })
  })

  test("that are as common come in rising order of red, then green, then blue", () => {
    const picture = pictureOf(4, ["ffffffff", "010000ff", "00ff00ff", "0000ffff"])
    expect(countColors(picture, 50).list.map(({ rgb }) => rgb)).toEqual([0x0000ff, 0x00ff00, 0x010000, 0xffffff])
  })

  /** Four colors, of which a higher one is more common than a lower one, and two are as common. */
  const MIXED = pictureOf(7, ["000001ff", "000002ff", "000002ff", "000003ff", "000003ff", "000003ff", "000004ff"])

  test.each([
    [1, [{ rgb: 3, pixels: 3 }]],
    [
      3,
      [
        { rgb: 3, pixels: 3 },
        { rgb: 2, pixels: 2 },
        { rgb: 1, pixels: 1 },
      ],
    ],
  ])("are cut to the %d most common, with how many there are still whole", (most, list) => {
    expect(countColors(MIXED, most)).toEqual({ distinct: 4, list })
  })

  test("are those of the opaque pixels alone", () => {
    const picture = pictureOf(3, ["102030ff", "102030fe", "10203001", "10203000", "405060fe", "70809000"])
    expect(countColors(picture, 50)).toEqual({ distinct: 1, list: [{ rgb: 0x102030, pixels: 1 }] })
  })

  test("are none where no pixel is opaque", () => {
    expect(countColors(pictureOf(2, ["102030fe", "40506000"]), 50)).toEqual({ distinct: 0, list: [] })
  })
})
