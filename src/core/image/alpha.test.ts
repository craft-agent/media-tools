import { describe, expect, test } from "bun:test"
import { RGBA_BYTES, type Rgba } from "../pixels/rgba"
import { measureAlpha } from "./alpha"

/** A picture `width` pixels wide whose pixels, row by row, have these alphas. */
function picture(width: number, alphas: readonly number[]): Rgba {
  const data = Uint8Array.from(alphas.flatMap((alpha) => [9, 9, 9, alpha]))
  return { width, height: alphas.length / width, data }
}

describe("the alpha of a picture", () => {
  test("is counted in three classes, with its mean", () => {
    expect(measureAlpha(picture(4, [0, 1, 254, 255]))).toEqual({
      transparent: 1,
      partial: 2,
      opaque: 1,
      mean: 127.5,
      box: {
        x: 1,
        y: 0,
        width: 3,
        height: 1,
        margins: { left: 1, top: 0, right: 0, bottom: 0 },
        offset: { x: 0.5, y: 0 },
      },
    })
  })

  test("has a mean kept to three decimals", () => {
    expect(measureAlpha(picture(3, [0, 0, 1])).mean).toBe(0.333)
    expect(measureAlpha(picture(3, [0, 1, 1])).mean).toBe(0.667)
    // One level in 2,000 pixels is half of the last decimal, which goes away from zero.
    expect(measureAlpha(picture(2_000, [1, ...new Array<number>(1_999).fill(0)])).mean).toBe(0.001)
    expect(measureAlpha(picture(2_001, [1, ...new Array<number>(2_000).fill(0)])).mean).toBe(0)
  })

  test("has an exact mean where the alphas add up to more than 32 bits hold", () => {
    // 4,200 by 4,100 opaque pixels add up to 4,391,100,000.
    const data = new Uint8Array(4_200 * 4_100 * RGBA_BYTES).fill(255)
    expect(measureAlpha({ width: 4_200, height: 4_100, data })).toMatchObject({ opaque: 17_220_000, mean: 255 })
  })

  test("is that of the one pixel of a picture of one", () => {
    expect(measureAlpha(picture(1, [200]), 200)).toEqual({
      transparent: 0,
      partial: 1,
      opaque: 0,
      mean: 200,
      box: {
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        margins: { left: 0, top: 0, right: 0, bottom: 0 },
        offset: { x: 0, y: 0 },
      },
      box_at_least: {
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        margins: { left: 0, top: 0, right: 0, bottom: 0 },
        offset: { x: 0, y: 0 },
        alpha: 200,
      },
    })
  })

  test("has no box where every pixel is fully transparent, and says so of both", () => {
    const counted = { transparent: 4, partial: 0, opaque: 0, mean: 0 }
    expect(measureAlpha(picture(2, [0, 0, 0, 0]))).toEqual({
      ...counted,
      absent: { box: "Every pixel is fully transparent." },
    })
    expect(measureAlpha(picture(2, [0, 0, 0, 0]), 1)).toEqual({
      ...counted,
      absent: { box: "Every pixel is fully transparent.", box_at_least: "No pixel has an alpha of at least 1." },
    })
  })

  test("has the box of the whole picture where every pixel is opaque", () => {
    const whole = {
      x: 0,
      y: 0,
      width: 3,
      height: 2,
      margins: { left: 0, top: 0, right: 0, bottom: 0 },
      offset: { x: 0, y: 0 },
    }
    expect(measureAlpha(picture(3, [255, 255, 255, 255, 255, 255]), 255)).toEqual({
      transparent: 0,
      partial: 0,
      opaque: 6,
      mean: 255,
      box: whole,
      box_at_least: { ...whole, alpha: 255 },
    })
  })

  /** A faint pixel in the bottom right corner, and an opaque one inside the picture. */
  const FAINT_CORNER = picture(4, [0, 0, 0, 0, 0, 255, 0, 0, 0, 0, 0, 3])

  test("is held by a box a lone faint pixel widens, and the box of at least an alpha is not", () => {
    const measured = measureAlpha(FAINT_CORNER, 4)
    expect(measured.box).toMatchObject({ x: 1, y: 1, width: 3, height: 2 })
    expect(measured.box_at_least).toMatchObject({ x: 1, y: 1, width: 1, height: 1, alpha: 4 })
    expect(measured.absent).toBeUndefined()
  })

  test("has the same box of an alpha of at least 1 as of the pixels that show", () => {
    const measured = measureAlpha(FAINT_CORNER, 1)
    expect(measured.box_at_least).toEqual({ ...measured.box!, alpha: 1 })
    // The faintest pixel that shows has an alpha of 1, and is of at least 1.
    const faintest = measureAlpha(picture(3, [0, 255, 0, 0, 0, 1]), 1)
    expect(faintest.box_at_least).toMatchObject({ x: 1, y: 0, width: 2, height: 2 })
    expect(measureAlpha(picture(3, [0, 255, 0, 0, 0, 1]), 2).box_at_least).toMatchObject({ x: 1, y: 0, width: 1 })
  })

  test("has a box of the opaque pixels alone at 255, and none where no pixel is opaque", () => {
    expect(measureAlpha(FAINT_CORNER, 255).box_at_least).toMatchObject({ x: 1, y: 1, width: 1, height: 1 })
    const none = measureAlpha(picture(2, [254, 0]), 255)
    expect(none.box_at_least).toBeUndefined()
    expect(none.box).toMatchObject({ width: 1, height: 1 })
    expect(none.absent).toEqual({ box_at_least: "No pixel has an alpha of at least 255." })
  })

  test("takes its box from the pixels furthest out, in whichever row each of them is", () => {
    expect(measureAlpha(picture(3, [0, 7, 0, 7, 0, 0, 0, 0, 7])).box).toMatchObject({
      x: 0,
      y: 0,
      width: 3,
      height: 3,
    })
  })
})
