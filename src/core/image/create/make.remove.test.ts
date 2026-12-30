import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { invoke } from "../../tool"
import { recordRead } from "../../record/read"
import { DEFAULT_LIMIT } from "../../result"
import { CASES, expectedPicture } from "../edit/edit.testing"
import { create, makeCreatePlace, pictureAt, putSource, type CreatePlace } from "./create.testing"
import { MAX_OPERATIONS } from "./schemas"

/** The place a test runs in. */
let place: CreatePlace

beforeEach(() => {
  place = makeCreatePlace()
})

afterEach(() => place.remove())

/** The colors of the ground of `pocket.png`, and of the band and the core of `banded.png`. */
const GROUND = "#10c840"
const BAND = "#f0f0f0"
const CORE = "#1e1ec8"

/** The box around the ten pixels of the ground's color in the pocket, as the image read gives a box. */
const POCKET = {
  x: 4,
  y: 3,
  width: 4,
  height: 3,
  margins: { left: 4, top: 3, right: 4, bottom: 3 },
  offset: { x: 0, y: 0 },
}

/** Those pixels, row by row from the top: the pocket holds a pixel of the subject and one a level off. */
const IN_POCKET = [
  ...[4, 6, 7].map((x) => ({ x, y: 3 })),
  ...[4, 5, 7].map((x) => ({ x, y: 4 })),
  ...[4, 5, 6, 7].map((x) => ({ x, y: 5 })),
]

/** What is left of a color no pixel of a file matches. */
const noneLeft = (hex: string, tolerance = 0) => ({
  hex,
  tolerance,
  opaque: 0,
  partial: 0,
  first: [],
  absent: { box: "No pixel that shows matches the color." },
})

/** A removal, as a call lists it. */
const removal = (color: string, by: "flood" | "key", tolerance?: number) => ({
  op: "remove",
  color,
  by,
  ...(tolerance === undefined ? {} : { tolerance }),
})

/** The written picture of a call. */
const written = (result: { files: { path: string }[] }) => pictureAt(result.files[0]!.path)

/** The pixels a kept case of a removal gives. */
const kept = (name: string) => expectedPicture(CASES.remove.find(({ expected }) => expected === name)!)

describe("a removed background", () => {
  test.each([
    ["flood", 79, { opaque: 10, partial: 0, box: POCKET, first: IN_POCKET }],
    ["key", 89, noneLeft(GROUND)],
  ] as const)("is written by %s, with what it counted and what is left in the file", async (by, gone, left) => {
    const path = putSource(place, "pocket")
    const result = await create(place, { path, operations: [removal("#10C840", by)] })
    expect(result.operations).toStrictEqual([
      {
        op: "remove",
        color: GROUND,
        tolerance: 0,
        by,
        matched: 89,
        reached: 79,
        unreached: 10,
        unreached_box: { x: 4, y: 3, width: 4, height: 3 },
        removed: gone,
        width: 12,
        height: 9,
      },
    ])
    expect(Object.keys(result.operations[0]!)).toEqual([
      "op",
      "color",
      "tolerance",
      "by",
      "matched",
      "reached",
      "unreached",
      "unreached_box",
      "removed",
      "width",
      "height",
    ])
    expect(await written(result)).toEqual(kept(`remove-pocket-${by}-0`))
    expect(result.files[0]!.key_colors).toEqual([{ hex: GROUND, tolerance: 0, ...left }])
    expect(result.files[0]!.alpha.transparent).toBe(gone)
    expect(result).not.toHaveProperty("cut")
  })

  test("is followed by a second that reaches what it uncovered", async () => {
    const path = putSource(place, "banded")
    const result = await create(place, { path, operations: [removal(BAND, "flood"), removal(CORE, "flood")] })
    expect(await written(result)).toEqual(kept("remove-banded-flood-core-after"))
    expect(result.operations.map(({ removed }) => removed)).toEqual([48, 14])
    expect(result.files[0]!.key_colors).toEqual([noneLeft(BAND), noneLeft(CORE)])
  })

  test("lists each pair of a color and a tolerance once, where the call first names it", async () => {
    const path = putSource(place, "banded")
    const operations = [
      removal(CORE, "flood"),
      removal(BAND, "flood"),
      removal(BAND, "flood", 1),
      removal("#F0F0F0", "key"),
    ]
    const result = await create(place, { path, operations })
    // The flood for the core ran before the band was gone, so it reached none of the core's 14 pixels.
    expect(result.files[0]!.key_colors).toMatchObject([
      { hex: CORE, tolerance: 0, opaque: 14, partial: 0, box: { x: 2, y: 2, width: 5, height: 3 } },
      { hex: BAND, tolerance: 0, opaque: 0, partial: 0 },
      { hex: BAND, tolerance: 1, opaque: 0, partial: 0 },
    ])
    expect(result.files[0]!.key_colors).toHaveLength(3)
  })

  test.each([
    ["before", 48, 36],
    ["after", 84, 0],
  ])("gives another picture where it comes %s a fit", async (order, transparent, left) => {
    const path = putSource(place, "banded")
    const pad = { op: "fit", mode: "pad", width: 11, height: 9, place: "middle", fill: BAND }
    const remove = removal(BAND, "flood")
    const operations = order === "before" ? [remove, pad] : [pad, remove]
    const result = await create(place, { path, operations })
    // The band is 48 pixels, and the canvas of 99 is filled around the picture of 63 with 36 of its color.
    expect(result.files[0]!.alpha.transparent).toBe(transparent)
    expect(result.files[0]!.key_colors).toMatchObject([{ opaque: left }])
  })

  test("is one of as many as a call can list, each of a color of its own", async () => {
    const path = putSource(place, "pocket")
    const colors = Array.from({ length: MAX_OPERATIONS }, (_, at) => `#0000${(at + 16).toString(16)}`)
    const result = await create(place, { path, operations: colors.map((color) => removal(color, "key")) })
    expect(result.operations.map(({ removed }) => removed)).toEqual(colors.map(() => 0))
    expect(result.files[0]!.key_colors).toEqual(colors.map((color) => noneLeft(color)))
  })

  test("is not spoken of in a file where the call removes nothing", async () => {
    const path = putSource(place, "pocket")
    const result = await create(place, { path, operations: [{ op: "flatten", color: "#000000" }] })
    expect(result.files[0]).not.toHaveProperty("key_colors")
    expect(JSON.parse(readFileSync(result.record, "utf8")).measures["image.png"]).not.toHaveProperty("key_colors")
  })
})

describe("the record of a removal", () => {
  test.each([
    ["flood", { opaque: 10, partial: 0, box: POCKET }],
    ["key", { opaque: 0, partial: 0 }],
  ] as const)("holds it as executed by %s, and what is left with no places and no reason", async (by, left) => {
    const path = putSource(place, "pocket")
    const result = await create(place, { path, operations: [removal("#10C840", by)] })
    const record = JSON.parse(readFileSync(result.record, "utf8"))
    expect(record.arguments.operations).toStrictEqual([{ op: "remove", color: GROUND, tolerance: 0, by }])
    expect(record.measures["image.png"].key_colors).toStrictEqual([{ hex: GROUND, tolerance: 0, ...left }])
    const verified = await invoke(recordRead, { method: "verify", path: result.folder }, place.ctx())
    expect(verified).toMatchObject({ record: { state: "well_formed" }, match_count: 1 })
  })
})

describe("the places of what is left", () => {
  test("are cut to the most a list holds, and counted over every color", async () => {
    const path = putSource(place, "pocket")
    const operations = [
      removal("#000000", "key"),
      removal("#000000", "key", 1),
      { op: "fit", mode: "pad", width: 20, height: 10, place: "top_left", fill: "#000000" },
    ]
    const result = await create(place, { path, operations })
    // The canvas of 200 is filled around the picture of 108: 92 black pixels, of each of the two colors.
    const colors = result.files[0]!.key_colors!
    expect(colors.map(({ opaque, first }) => [opaque, first.length])).toEqual([
      [92, DEFAULT_LIMIT],
      [92, DEFAULT_LIMIT],
    ])
    // Rows 0 to 5 hold 8 each right of the picture, so the fiftieth place is the second of row 6.
    expect([colors[0]!.first[0], colors[0]!.first[49]]).toEqual([
      { x: 12, y: 0 },
      { x: 13, y: 6 },
    ])
    expect(result.cut).toEqual({ "files.key_colors.first": 84 })
  })
})
