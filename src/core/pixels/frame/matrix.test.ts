import { describe, expect, test } from "bun:test"
import { RGBA_BYTES } from "../rgba"
import type { FrameRange } from "./layouts"
import { matrixOf, rgbRow } from "./matrix"

/** A pixel's luma, Cb and Cr, and the red, green and blue that must come of them. */
type Sample = [[number, number, number], [number, number, number]]

/** Samples of full range, each with the pixel it must give. */
const FULL: Sample[] = [
  [
    [0, 128, 128],
    [0, 0, 0],
  ],
  [
    [255, 128, 128],
    [255, 255, 255],
  ],
  [
    [128, 128, 128],
    [128, 128, 128],
  ],
  [
    [76, 85, 255],
    [254, 0, 0],
  ],
  [
    [150, 44, 21],
    [0, 255, 1],
  ],
  [
    [29, 255, 107],
    [0, 0, 254],
  ],
  [
    [255, 0, 0],
    [76, 255, 28],
  ],
  [
    [0, 255, 255],
    [178, 0, 225],
  ],
  [
    [16, 128, 128],
    [16, 16, 16],
  ],
  [
    [235, 128, 128],
    [235, 235, 235],
  ],
  [
    [81, 90, 240],
    [238, 14, 14],
  ],
  [
    [145, 54, 34],
    [13, 238, 14],
  ],
  [
    [41, 240, 110],
    [16, 15, 239],
  ],
  [
    [235, 16, 16],
    [78, 255, 37],
  ],
  [
    [16, 240, 240],
    [173, 0, 214],
  ],
  [
    [100, 200, 60],
    [5, 124, 228],
  ],
  [
    [200, 60, 200],
    [255, 172, 80],
  ],
  [
    [1, 129, 127],
    [0, 1, 3],
  ],
  [
    [254, 127, 129],
    [255, 254, 252],
  ],
  // Green lies exactly at a half, which goes up.
  [
    [100, 78, 178],
    [170, 82, 11],
  ],
  [
    [100, 178, 78],
    [30, 119, 189],
  ],
]

/** Samples of limited range, each with the pixel it must give. */
const LIMITED: Sample[] = [
  [
    [0, 128, 128],
    [0, 0, 0],
  ],
  [
    [255, 128, 128],
    [255, 255, 255],
  ],
  [
    [128, 128, 128],
    [130, 130, 130],
  ],
  [
    [76, 85, 255],
    [255, 0, 0],
  ],
  [
    [150, 44, 21],
    [0, 255, 0],
  ],
  [
    [29, 255, 107],
    [0, 0, 255],
  ],
  [
    [255, 0, 0],
    [74, 255, 20],
  ],
  [
    [0, 255, 255],
    [184, 0, 238],
  ],
  [
    [16, 128, 128],
    [0, 0, 0],
  ],
  [
    [235, 128, 128],
    [255, 255, 255],
  ],
  [
    [81, 90, 240],
    [254, 0, 0],
  ],
  [
    [145, 54, 34],
    [0, 255, 1],
  ],
  [
    [41, 240, 110],
    [0, 0, 255],
  ],
  [
    [235, 16, 16],
    [76, 255, 29],
  ],
  [
    [16, 240, 240],
    [179, 0, 226],
  ],
  [
    [100, 200, 60],
    [0, 125, 243],
  ],
  [
    [200, 60, 200],
    [255, 182, 77],
  ],
  [
    [1, 129, 127],
    [0, 0, 0],
  ],
  [
    [254, 127, 129],
    [255, 255, 255],
  ],
]

/** The red, green and blue of one pixel. */
function rgb(range: FrameRange, [y, cb, cr]: Sample[0]): number[] {
  const out = new Uint8Array(RGBA_BYTES)
  rgbRow(matrixOf(range), Uint8Array.of(y), 0, Uint8Array.of(cb), Uint8Array.of(cr), 1, out, 0)
  return [...out.subarray(0, 3)]
}

describe("luma and color as red, green and blue", () => {
  test.each(FULL)("in full range, of %j", (samples, pixel) => {
    expect(rgb("full", samples)).toEqual(pixel)
  })

  test.each(LIMITED)("in limited range, of %j", (samples, pixel) => {
    expect(rgb("limited", samples)).toEqual(pixel)
  })

  test("are read from and written to where they are asked, with each fourth byte left as it was", () => {
    const out = new Uint8Array(4 * RGBA_BYTES).fill(7)
    const luma = Uint8Array.of(9, 9, 255, 128)
    const color = Uint8Array.of(128, 128)
    rgbRow(matrixOf("full"), luma, 2, color, color, 2, out, RGBA_BYTES)
    expect([...out]).toEqual([7, 7, 7, 7, 255, 255, 255, 7, 128, 128, 128, 7, 7, 7, 7, 7])
  })
})
