import { describe, expect, test } from "bun:test"
import { PictureError } from "../../file/picture/error"
import { hexPixels } from "../pixels.testing"
import { RGBA_BYTES } from "../rgba"
import { expand, type PngStore } from "./expand"

/** The pixels of one row of `width` pixels, each as eight hexadecimal digits. */
function row(store: PngStore, width: number, stored: number[]): string[] {
  const picture = { width, height: 1, data: new Uint8Array(width * RGBA_BYTES) }
  expand(Uint8Array.from([0, ...stored]), 0, { x0: 0, y0: 0, dx: 1, dy: 1, width, height: 1 }, store, picture)
  return hexPixels(picture.data)
}

const PALETTE = Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12)
const COLORS = ["010203ff", "040506ff", "070809ff", "0a0b0cff"]

describe("a row of a pass as pixels", () => {
  test.each([
    [1, 3, [0b10100000], ["ffffffff", "000000ff", "ffffffff"]],
    [2, 4, [0b00011011], ["000000ff", "555555ff", "aaaaaaff", "ffffffff"]],
    [4, 3, [0x0f, 0x80], ["000000ff", "ffffffff", "888888ff"]],
    [8, 3, [0, 128, 255], ["000000ff", "808080ff", "ffffffff"]],
    [16, 2, [0x12, 0x34, 0xff, 0x00], ["121212ff", "ffffffff"]],
  ])("spreads gray of %i bits over 8", (bits, width, stored, pixels) => {
    expect(row({ bits, color: "gray" }, width, stored)).toEqual(pixels)
  })

  test("takes the upper byte of the samples of the other colors", () => {
    expect(row({ bits: 8, color: "rgb" }, 2, [1, 2, 3, 4, 5, 6])).toEqual(["010203ff", "040506ff"])
    expect(row({ bits: 16, color: "rgb" }, 1, [0x11, 0xaa, 0x22, 0xbb, 0x33, 0xcc])).toEqual(["112233ff"])
    expect(row({ bits: 8, color: "gray_alpha" }, 2, [7, 9, 1, 2])).toEqual(["07070709", "01010102"])
    expect(row({ bits: 16, color: "gray_alpha" }, 1, [0x12, 0x34, 0x56, 0x78])).toEqual(["12121256"])
    expect(row({ bits: 8, color: "rgba" }, 2, [1, 2, 3, 4, 5, 6, 7, 8])).toEqual(["01020304", "05060708"])
    expect(row({ bits: 16, color: "rgba" }, 1, [1, 0xaa, 2, 0xbb, 3, 0xcc, 4, 0xdd])).toEqual(["01020304"])
  })

  test.each([
    [1, 3, [0b01000000], [0, 1, 0]],
    [2, 4, [0b11100100], [3, 2, 1, 0]],
    [4, 2, [0x31], [3, 1]],
    [8, 2, [2, 0], [2, 0]],
  ])("takes the colors of a palette by indexes of %i bits", (bits, width, stored, indexes) => {
    expect(row({ bits, color: "palette", palette: PALETTE }, width, stored)).toEqual(indexes.map((i) => COLORS[i]))
  })

  test("takes a palette's alpha from the transparency chunk, and none past its end", () => {
    const store: PngStore = { bits: 8, color: "palette", palette: PALETTE, transparency: Uint8Array.of(0, 128) }
    expect(row(store, 3, [0, 1, 2])).toEqual(["01020300", "04050680", "070809ff"])
  })

  test("is refused where an index lies past the palette", () => {
    const store: PngStore = { bits: 8, color: "palette", palette: PALETTE.subarray(0, 6) }
    expect(() => row(store, 1, [2])).toThrow(new PictureError("A pixel names a color past the end of its palette."))
  })

  test.each([
    [1, [0, 1], [0b10_000000], ["ffffff00", "000000ff"]],
    [2, [0, 0b110], [0b10_11_0000], ["aaaaaa00", "ffffffff"]],
    [4, [0, 0x0a], [0xa5], ["aaaaaa00", "555555ff"]],
    [8, [0xff, 128], [128, 129], ["80808000", "818181ff"]],
    [16, [0x12, 0x34], [0x12, 0x34, 0x12, 0x35], ["12121200", "121212ff"]],
  ])("makes the named gray of %i bits transparent, by all its bits", (bits, mark, stored, pixels) => {
    expect(row({ bits, color: "gray", transparency: Uint8Array.from(mark) }, 2, stored)).toEqual(pixels)
  })

  test.each([
    [8, [0, 1, 0, 2, 0, 3], [1, 2, 3, 1, 2, 4], ["01020300", "010204ff"]],
    [16, [1, 2, 3, 4, 5, 6], [1, 2, 3, 4, 5, 6, 1, 2, 3, 4, 5, 7], ["01030500", "010305ff"]],
  ])("makes the named color of %i bits transparent, by all its bits", (bits, mark, stored, pixels) => {
    expect(row({ bits, color: "rgb", transparency: Uint8Array.from(mark) }, 2, stored)).toEqual(pixels)
  })

  test("applies no transparency chunk to a picture with a channel of its own", () => {
    const transparency = Uint8Array.of(0, 1, 0, 2, 0, 3)
    expect(row({ bits: 8, color: "gray_alpha", transparency }, 1, [1, 9])).toEqual(["01010109"])
    expect(row({ bits: 8, color: "rgba", transparency }, 1, [1, 2, 3, 9])).toEqual(["01020309"])
  })

  test("lands where its pass lies in the picture", () => {
    const picture = { width: 4, height: 3, data: new Uint8Array(4 * 3 * RGBA_BYTES) }
    const stored = [9, 0, 1, 1, 1, 1, 2, 2, 2, 2, 0, 3, 3, 3, 3, 4, 4, 4, 4]
    const pass = { x0: 1, y0: 0, dx: 2, dy: 2, width: 2, height: 2 }
    expand(Uint8Array.from(stored), 1, pass, { bits: 8, color: "rgba" }, picture)
    const firsts = picture.data.filter((_, index) => index % RGBA_BYTES === 0)
    expect([...firsts]).toEqual([0, 1, 0, 2, 0, 0, 0, 0, 0, 3, 0, 4])
    expect(picture.data).toEqual(Uint8Array.from([...firsts].flatMap((value) => new Array(RGBA_BYTES).fill(value))))
  })
})
