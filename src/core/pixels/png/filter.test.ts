import { describe, expect, test } from "bun:test"
import { fixturePicture, FIXTURES } from "../pixels.testing"
import { RGBA_BYTES } from "../rgba"
import { filtered } from "./filter"
import { secondReading, withoutAlpha } from "./filter.testing"
import { unfilter } from "./unfilter"

/** The bytes of a pixel without its alpha. */
const RGB_BYTES = 3

/** Each fixture's pixels as the rows of a picture with alpha and as those of one without. */
const PICTURES = FIXTURES.flatMap((name) => {
  const { width, height, data } = fixturePicture(name)
  return [
    { name, rows: data, height, step: RGBA_BYTES, rowLength: width * RGBA_BYTES },
    { name, rows: withoutAlpha(data), height, step: RGB_BYTES, rowLength: width * RGB_BYTES },
  ]
})

/** The last row of these rows of four bytes, behind the byte of its filter. */
const lastFiltered = (...rows: number[][]) => [
  ...filtered(Uint8Array.from(rows.flat()), rows.length, 4, 1, true).subarray(-5),
]

describe("the filters of a picture's rows", () => {
  test.each([
    ["sub before Paeth, of the same sum", [[200, 200, 200, 200]], [1, 200, 0, 0, 0]],
    [
      "up before Paeth, of the same sum",
      [
        [200, 200, 200, 200],
        [200, 200, 200, 200],
      ],
      [2, 0, 0, 0, 0],
    ],
    ["none before up, of the same sum", [[1, 255, 2, 254]], [0, 1, 255, 2, 254]],
    [
      "average, of the smallest sum",
      [
        [10, 20, 30, 40],
        [5, 12, 21, 30],
      ],
      [3, 0, 0, 0, 0],
    ],
    [
      "Paeth, of the smallest sum",
      [
        [0, 0, 100, 100],
        [50, 50, 100, 100],
      ],
      [4, 50, 0, 0, 0],
    ],
  ])("take %s", (_, rows, last) => {
    expect(lastFiltered(...rows)).toEqual(last)
  })

  test("are none of each row where none is to be chosen", () => {
    const rows = Uint8Array.from([200, 200, 200, 200])
    expect(filtered(rows, 2, 2, 1, false)).toEqual(Uint8Array.from([0, 200, 200, 0, 200, 200]))
  })

  test("are those a second reading of the rule gives for the pixels of every fixture", () => {
    for (const { name, rows, height, rowLength, step } of PICTURES) {
      const data = filtered(rows, height, rowLength, step, true)
      expect([name, step, data]).toEqual([name, step, secondReading(rows, height, rowLength, step)])
    }
  })

  test("are undone to the rows they were made of, which are left as they were", () => {
    for (const { name, rows, height, rowLength, step } of PICTURES) {
      const kept = rows.slice()
      const data = filtered(rows, height, rowLength, step, true)
      unfilter(data, 0, height, rowLength, step)
      const undone = data.filter((_, index) => index % (rowLength + 1) !== 0)
      expect([name, step, undone]).toEqual([name, step, kept])
      expect(rows).toEqual(kept)
    }
  })
})
