import { describe, expect, test } from "bun:test"
import { PictureError } from "../../file/picture/error"
import { unfilter } from "./unfilter"

/** Two rows of two pixels, as a filter stores them and as they are once it is undone. */
type Case = { step: number; stored: [number[], number[]]; undone: [number[], number[]] }

const ONE: Case["stored"] = [
  [10, 200],
  [100, 60],
]
const THREE: Case["stored"] = [
  [10, 20, 30, 40, 50, 60],
  [5, 5, 5, 7, 8, 9],
]
const FOUR: Case["stored"] = [
  [1, 2, 3, 4, 5, 6, 7, 8],
  [10, 10, 10, 10, 1, 1, 1, 1],
]

const FILTERS: [string, number, Case[]][] = [
  [
    "none",
    0,
    [
      { step: 1, stored: ONE, undone: ONE },
      { step: 3, stored: THREE, undone: THREE },
      { step: 4, stored: FOUR, undone: FOUR },
    ],
  ],
  [
    "sub",
    1,
    [
      {
        step: 1,
        stored: ONE,
        undone: [
          [10, 210],
          [100, 160],
        ],
      },
      {
        step: 3,
        stored: THREE,
        undone: [
          [10, 20, 30, 50, 70, 90],
          [5, 5, 5, 12, 13, 14],
        ],
      },
      {
        step: 4,
        stored: FOUR,
        undone: [
          [1, 2, 3, 4, 6, 8, 10, 12],
          [10, 10, 10, 10, 11, 11, 11, 11],
        ],
      },
    ],
  ],
  [
    "up",
    2,
    [
      {
        step: 1,
        stored: ONE,
        undone: [
          [10, 200],
          [110, 4],
        ],
      },
      {
        step: 3,
        stored: THREE,
        undone: [
          [10, 20, 30, 40, 50, 60],
          [15, 25, 35, 47, 58, 69],
        ],
      },
      {
        step: 4,
        stored: FOUR,
        undone: [
          [1, 2, 3, 4, 5, 6, 7, 8],
          [11, 12, 13, 14, 6, 7, 8, 9],
        ],
      },
    ],
  ],
  [
    "average",
    3,
    [
      {
        step: 1,
        stored: ONE,
        undone: [
          [10, 205],
          [105, 215],
        ],
      },
      {
        step: 3,
        stored: THREE,
        undone: [
          [10, 20, 30, 45, 60, 75],
          [10, 15, 20, 34, 45, 56],
        ],
      },
      {
        step: 4,
        stored: FOUR,
        undone: [
          [1, 2, 3, 4, 5, 7, 8, 10],
          [10, 11, 11, 12, 8, 10, 10, 12],
        ],
      },
    ],
  ],
  [
    "Paeth",
    4,
    [
      {
        step: 1,
        stored: ONE,
        undone: [
          [10, 210],
          [110, 14],
        ],
      },
      {
        step: 3,
        stored: THREE,
        undone: [
          [10, 20, 30, 50, 70, 90],
          [15, 25, 35, 57, 78, 99],
        ],
      },
      {
        step: 4,
        stored: FOUR,
        undone: [
          [1, 2, 3, 4, 6, 8, 10, 12],
          [11, 12, 13, 14, 12, 13, 14, 15],
        ],
      },
    ],
  ],
]

/** Rows behind the byte of their filter, after two bytes of something else. */
const behind = (filter: number, rows: number[][]) => Uint8Array.from([9, 9, ...rows.flatMap((row) => [filter, ...row])])

describe("the filters of a pass's rows", () => {
  test.each(FILTERS)("are undone in place: %s", (_, filter, cases) => {
    for (const { step, stored, undone } of cases) {
      const data = behind(filter, stored)
      unfilter(data, 2, 2, stored[0].length, step)
      expect(data).toEqual(behind(filter, undone))
    }
  })

  test.each([
    ["the one to the left", [10, 12], 90, 101],
    ["the one to the upper left", [60, 100], 206, 61],
    ["the one to the left before the upper left, as near as it", [10, 14], 248, 3],
    ["the one above before the upper left, as near as it", [10, 2], 4, 3],
  ])("take as Paeth's neighbor %s", (_, above, first, second) => {
    const data = Uint8Array.from([0, ...above, 4, first, 1])
    unfilter(data, 0, 2, 2, 1)
    expect(data[5]).toBe(second)
  })

  test("are refused where a row has one no PNG has", () => {
    const data = Uint8Array.from([0, 1, 5, 1])
    expect(() => unfilter(data, 0, 2, 1, 1)).toThrow(
      new PictureError("A row of its picture data has a filter no PNG has."),
    )
  })
})
