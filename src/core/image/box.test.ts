import { describe, expect, test } from "bun:test"
import { placed } from "./box"

describe("a box placed in its picture", () => {
  test("has its margins and, in an odd picture, the offset of its middle in halves", () => {
    expect(placed({ x: 1, y: 2, width: 4, height: 3 }, { width: 9, height: 7 })).toEqual({
      x: 1,
      y: 2,
      width: 4,
      height: 3,
      margins: { left: 1, top: 2, right: 4, bottom: 2 },
      offset: { x: -1.5, y: 0 },
    })
  })

  test("has its offset to the right and down as more than 0, in an even picture", () => {
    expect(placed({ x: 6, y: 5, width: 3, height: 2 }, { width: 10, height: 8 })).toEqual({
      x: 6,
      y: 5,
      width: 3,
      height: 2,
      margins: { left: 6, top: 5, right: 1, bottom: 1 },
      offset: { x: 2.5, y: 2 },
    })
  })

  test("has no margin and no offset where it is the whole picture", () => {
    expect(placed({ x: 0, y: 0, width: 5, height: 4 }, { width: 5, height: 4 })).toEqual({
      x: 0,
      y: 0,
      width: 5,
      height: 4,
      margins: { left: 0, top: 0, right: 0, bottom: 0 },
      offset: { x: 0, y: 0 },
    })
  })

  test("lies to the left and up of the middle where it is in the top left corner", () => {
    expect(placed({ x: 0, y: 0, width: 1, height: 1 }, { width: 4, height: 3 })).toEqual({
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      margins: { left: 0, top: 0, right: 3, bottom: 2 },
      offset: { x: -1.5, y: -1 },
    })
  })
})
