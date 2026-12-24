import { describe, expect, test } from "bun:test"
import { colorRow } from "./color"

/** Bytes around a plane among a frame's, which no pixel takes. */
const AROUND = [99, 99, 99]

/** The color of each pixel of a picture, a row at a time, from a plane that lies among other bytes. */
function colors(plane: number[][], across: 1 | 2, down: 1 | 2, width: number, height: number): number[][] {
  const frame = Uint8Array.from([...AROUND, ...plane.flat(), ...AROUND])
  const size = { width: plane[0].length, height: plane.length }
  return Array.from({ length: height }, (_, y) => {
    const row = new Uint8Array(width)
    colorRow(frame, AROUND.length, size, across, down, y, row)
    return [...row]
  })
}

/** Two rows of two samples, halved along both sides. */
const SQUARE = [
  [10, 20],
  [30, 40],
]

/** Two rows of three samples. */
const WIDE = [
  [0, 8, 255],
  [100, 50, 10],
]

describe("the color of a row", () => {
  test("takes 9, 3, 3 and 1 of sixteen where both sides are halved, with each edge for what lies past it", () => {
    // Row 1, pixel 1: 9 * 10 + 3 * 20 + 3 * 30 + 40 = 280, and (280 + 8) >> 4 = 18.
    // Row 0 has no sample above and row 3 none below; pixels 0 and 3 have none before and after.
    expect(colors(SQUARE, 2, 2, 4, 4)).toEqual([
      [10, 13, 18, 20],
      [15, 18, 23, 25],
      [25, 28, 33, 35],
      [30, 33, 38, 40],
    ])
  })

  test("ends on a sample that covers one pixel where both sides are odd", () => {
    expect(colors(SQUARE, 2, 2, 3, 3)).toEqual([
      [10, 13, 18],
      [15, 18, 23],
      [25, 28, 33],
    ])
  })

  test("takes the one column of a plane one sample wide for the sample beside it", () => {
    // Both columns of the sum are that one, so a row takes 12 of sixteen of the nearer sample and 4 of the other.
    // Row 0 has no sample above: 40. Row 1: 12 * 40 + 4 * 200 = 1280, and (1280 + 8) >> 4 = 80.
    // Row 2: 12 * 200 + 4 * 40 = 2560, and (2560 + 8) >> 4 = 160. Row 3 has no sample below: 200.
    expect(colors([[40], [200]], 2, 2, 1, 3)).toEqual([[40], [80], [160]])
    expect(colors([[40], [200]], 2, 2, 2, 4)).toEqual([
      [40, 40],
      [80, 80],
      [160, 160],
      [200, 200],
    ])
  })

  test("takes the one row of a plane one sample high for the sample above or below it", () => {
    // Both rows of the sum are that one, so a pixel takes 12 of sixteen of the nearer sample and 4 of the other.
    // Pixel 0 has no sample before: 40. Pixel 1: 12 * 40 + 4 * 200 = 1280, and (1280 + 8) >> 4 = 80.
    // Pixel 2: 12 * 200 + 4 * 40 = 2560, and (2560 + 8) >> 4 = 160. Pixel 3 has no sample after: 200.
    expect(colors([[40, 200]], 2, 2, 3, 1)).toEqual([[40, 80, 160]])
    expect(colors([[40, 200]], 2, 2, 4, 2)).toEqual([
      [40, 80, 160, 200],
      [40, 80, 160, 200],
    ])
  })

  test("takes 3 and 1 of four where it is halved across alone", () => {
    // Row 0, pixel 3: 3 * 8 + 255 = 279, and (279 + 2) >> 2 = 70. Pixel 4: 3 * 255 + 8 = 773, and 775 >> 2 = 193.
    // Row 1, pixel 1: 3 * 100 + 50 = 350, and 352 >> 2 = 88.
    expect(colors(WIDE, 2, 1, 6, 2)).toEqual([
      [0, 2, 6, 70, 193, 255],
      [100, 88, 63, 40, 20, 10],
    ])
    expect(colors(WIDE, 2, 1, 5, 2)).toEqual([
      [0, 2, 6, 70, 193],
      [100, 88, 63, 40, 20],
    ])
  })

  test("takes 3 and 1 of four where it is halved down alone", () => {
    // Row 1: 3 * 0 + 100, 3 * 8 + 50 and 3 * 255 + 10, each with 2 added and shifted by 2: 25, 19 and 194.
    // Row 2: 3 * 100 + 0, 3 * 50 + 8 and 3 * 10 + 255: 75, 40 and 71.
    expect(colors(WIDE, 1, 2, 3, 4)).toEqual([
      [0, 8, 255],
      [25, 19, 194],
      [75, 40, 71],
      [100, 50, 10],
    ])
    expect(colors(WIDE, 1, 2, 3, 3)).toEqual([
      [0, 8, 255],
      [25, 19, 194],
      [75, 40, 71],
    ])
  })

  test("is the plane's own where it is halved along no side", () => {
    expect(colors(WIDE, 1, 1, 3, 2)).toEqual(WIDE)
  })

  test.each<[1 | 2, 1 | 2, number, number]>([
    [2, 2, 2, 2],
    [2, 2, 1, 1],
    [2, 1, 2, 1],
    [1, 2, 1, 2],
    [1, 1, 1, 1],
  ])("is the one sample of a plane, halved %i across and %i down, at %i by %i", (across, down, width, height) => {
    expect(colors([[201]], across, down, width, height)).toEqual(new Array(height).fill(new Array(width).fill(201)))
  })
})
