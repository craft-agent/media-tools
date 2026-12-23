import { describe, expect, test } from "bun:test"
import { pictureOf } from "../pixels/pixels.testing"
import { countKeys } from "./keys"

/** What is counted of a key color that no pixel of a picture of this size matches. */
const none = (width: number, height: number) => ({
  opaque: 0,
  partial: 0,
  extent: { left: width, top: height, right: -1, bottom: -1 },
  first: [],
})

describe("what is left of a key color", () => {
  test("is the color alone at a tolerance of 0", () => {
    const picture = pictureOf(4, ["646464ff", "656464ff", "646364ff", "646465ff"])
    expect(countKeys(picture, [{ rgb: 0x646464, tolerance: 0 }], 50)).toEqual([
      { opaque: 1, partial: 0, extent: { left: 0, top: 0, right: 0, bottom: 0 }, first: [{ x: 0, y: 0 }] },
    ])
  })

  test.each([
    ["red", ["676464ff", "616464ff", "686464ff", "606464ff"]],
    ["green", ["646764ff", "646164ff", "646864ff", "646064ff"]],
    ["blue", ["646467ff", "646461ff", "646468ff", "646460ff"]],
  ])("is matched at the tolerance and not one level past it, in %s", (_channel, pixels) => {
    const [count] = countKeys(pictureOf(4, pixels), [{ rgb: 0x646464, tolerance: 3 }], 50)
    expect(count).toMatchObject({
      opaque: 2,
      partial: 0,
      first: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
      ],
    })
  })

  test("is counted apart where opaque and where partly transparent, and never where fully transparent", () => {
    const picture = pictureOf(4, ["00ff0000", "00ff00ff", "00ff00fe", "00ff0001"])
    expect(countKeys(picture, [{ rgb: 0x00ff00, tolerance: 0 }], 50)).toEqual([
      {
        opaque: 1,
        partial: 2,
        extent: { left: 1, top: 0, right: 3, bottom: 0 },
        first: [
          { x: 1, y: 0 },
          { x: 2, y: 0 },
          { x: 3, y: 0 },
        ],
      },
    ])
  })

  /** A picture of 3 by 3 pixels whose matches of black are met neither leftmost nor rightmost first. */
  const SCATTERED = pictureOf(3, [
    "ffffffff",
    "000000ff",
    "ffffffff",
    "ffffffff",
    "ffffffff",
    "00000080",
    "000000ff",
    "ffffffff",
    "ffffffff",
  ])

  test("lies in the extent of its matches, with their places row by row", () => {
    expect(countKeys(SCATTERED, [{ rgb: 0, tolerance: 0 }], 50)).toEqual([
      {
        opaque: 2,
        partial: 1,
        extent: { left: 0, top: 0, right: 2, bottom: 2 },
        first: [
          { x: 1, y: 0 },
          { x: 2, y: 1 },
          { x: 0, y: 2 },
        ],
      },
    ])
  })

  test("keeps no more places than asked for, with the counts and the extent whole", () => {
    expect(countKeys(SCATTERED, [{ rgb: 0, tolerance: 0 }], 2)).toEqual([
      {
        opaque: 2,
        partial: 1,
        extent: { left: 0, top: 0, right: 2, bottom: 2 },
        first: [
          { x: 1, y: 0 },
          { x: 2, y: 1 },
        ],
      },
    ])
  })

  test("is counted for each key on its own, one pixel for every key it matches", () => {
    const picture = pictureOf(3, ["0a0a0aff", "0c0c0cff", "101010ff"])
    const keys = [
      { rgb: 0x0a0a0a, tolerance: 2 },
      { rgb: 0x0e0e0e, tolerance: 2 },
    ]
    expect(countKeys(picture, keys, 50)).toEqual([
      {
        opaque: 2,
        partial: 0,
        extent: { left: 0, top: 0, right: 1, bottom: 0 },
        first: [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
        ],
      },
      {
        opaque: 2,
        partial: 0,
        extent: { left: 1, top: 0, right: 2, bottom: 0 },
        first: [
          { x: 1, y: 0 },
          { x: 2, y: 0 },
        ],
      },
    ])
  })

  test("is nothing of a key that nothing matches", () => {
    const keys = [
      { rgb: 0x123456, tolerance: 0 },
      { rgb: 0x000000, tolerance: 0 },
    ]
    expect(countKeys(SCATTERED, keys, 50)[0]).toEqual(none(3, 3))
  })
})
