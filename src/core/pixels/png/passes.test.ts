import { describe, expect, test } from "bun:test"
import { dataBytes, passesOf, rowBytes } from "./passes"

const pass = (x0: number, y0: number, dx: number, dy: number, width: number, height: number) => ({
  x0,
  y0,
  dx,
  dy,
  width,
  height,
})

describe("the passes of a picture", () => {
  test("are the whole of it where it is stored in one", () => {
    expect(passesOf(9, 7, false)).toEqual([pass(0, 0, 1, 1, 9, 7)])
  })

  test("are seven where it is stored in seven", () => {
    expect(passesOf(8, 8, true).map(({ width, height }) => [width, height])).toEqual([
      [1, 1],
      [1, 1],
      [2, 1],
      [2, 2],
      [4, 2],
      [4, 4],
      [8, 4],
    ])
  })

  test("leave out those that hold no pixel", () => {
    expect(passesOf(1, 1, true)).toEqual([pass(0, 0, 8, 8, 1, 1)])
    expect(passesOf(2, 3, true)).toEqual([
      pass(0, 0, 8, 8, 1, 1),
      pass(0, 2, 2, 4, 1, 1),
      pass(1, 0, 2, 2, 1, 2),
      pass(0, 1, 1, 2, 2, 1),
    ])
    expect(passesOf(5, 1, true)).toEqual([
      pass(0, 0, 8, 8, 1, 1),
      pass(4, 0, 8, 8, 1, 1),
      pass(2, 0, 4, 4, 1, 1),
      pass(1, 0, 2, 2, 2, 1),
    ])
  })

  test("hold together every pixel once", () => {
    const met = new Array<number>(9 * 7).fill(0)
    for (const { x0, y0, dx, dy, width, height } of passesOf(9, 7, true)) {
      for (let row = 0; row < height; row++) {
        for (let column = 0; column < width; column++) met[(y0 + row * dy) * 9 + x0 + column * dx]++
      }
    }
    expect(met).toEqual(new Array<number>(9 * 7).fill(1))
  })
})

describe("the bytes of a picture's data", () => {
  test("round a row up to whole bytes", () => {
    expect(rowBytes(9, 1, 1)).toBe(2)
    expect(rowBytes(9, 1, 2)).toBe(3)
    expect(rowBytes(9, 4, 16)).toBe(72)
  })

  test("hold each row behind the byte of its filter", () => {
    expect(dataBytes(passesOf(9, 7, false), 4, 8)).toBe(7 * 37)
  })
})
