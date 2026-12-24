import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { makeCreatePlace, refusal, type CreatePlace } from "./create.testing"
import { MAX_OPERATIONS } from "./schemas"

/** The place a test runs in. */
let place: CreatePlace

beforeEach(() => {
  place = makeCreatePlace()
})

afterEach(() => place.remove())

/** A box a crop keeps. */
const BOX = { x: 0, y: 0, width: 2, height: 2 } as const

/** A fit by containing, with every field it needs. */
const CONTAIN = {
  op: "fit",
  mode: "contain",
  width: 4,
  height: 4,
  place: "middle",
  fill: "transparent",
  rule: "box",
} as const

describe("an operation a schema refuses", () => {
  test.each<[name: string, operations: unknown[]]>([
    ["a field no operation has", [{ op: "turn", angle: 90 }]],
    ["no `op`", [{ x: 1 }]],
    ["an `op` that is none", [{ op: "rotate" }]],
    ["a place under 0", [{ op: "crop", ...BOX, x: -1 }]],
    ["a side of no pixels", [{ op: "crop", ...BOX, width: 0 }]],
    ["a side past the longest", [{ op: "crop", ...BOX, width: 32_768 }]],
    ["an alpha of 0", [{ op: "trim", alpha_at_least: 0 }]],
    ["an alpha past 255", [{ op: "trim", alpha_at_least: 256 }]],
    ["a way of fitting that is none", [{ ...CONTAIN, mode: "stretch" }]],
    ["a place that is none", [{ ...CONTAIN, place: "center" }]],
    ["a fill that is no color", [{ ...CONTAIN, fill: "red" }]],
    ["a fill that only holds the word", [{ ...CONTAIN, fill: "not transparent" }]],
    ["a rule that is none", [{ ...CONTAIN, rule: "lanczos" }]],
    ["a color of three digits", [{ op: "flatten", color: "#fff" }]],
    ["a tolerance under 0", [{ op: "remove", color: "#000000", by: "key", tolerance: -1 }]],
    ["a tolerance past 255", [{ op: "remove", color: "#000000", by: "key", tolerance: 256 }]],
    ["a tolerance that is not whole", [{ op: "remove", color: "#000000", by: "key", tolerance: 0.5 }]],
    ["a way of removing that is none", [{ op: "remove", color: "#000000", by: "both" }]],
    ["an operation that holds an object", [{ op: "crop", box: BOX }]],
    ["one operation too many", Array.from({ length: MAX_OPERATIONS + 1 }, () => ({ op: "trim" }))],
  ])("is one with %s", async (_, operations) => {
    expect(await refusal(place, { path: "a.png", operations })).toMatchObject({
      code: "invalid_argument",
      message: expect.stringContaining("Invalid arguments for media_image_create: "),
    })
  })

  test.each<[name: string, more: Record<string, unknown>]>([
    ["a format that is not written", { format: "jpeg" }],
    ["a name with a dot", { name: "a.png" }],
    ["a name that starts with a dash", { name: "-a" }],
    ["a name of 41 characters", { name: "a".repeat(41) }],
    ["a cap of 0", { max_size_bytes: 0 }],
    ["an argument it does not have", { output: "x" }],
  ])("is a call with %s", async (_, more) => {
    expect(await refusal(place, { path: "a.png", ...more })).toMatchObject({ code: "invalid_argument" })
  })
})

describe("a source named by a URL", () => {
  test("is refused before anything is opened", async () => {
    expect(await refusal(place, { path: "https://example.com/a.png" })).toMatchObject({
      code: "invalid_argument",
      message: "A file is named by a path, never a URL.",
    })
  })
})

describe("an operation that cannot be executed", () => {
  test("is refused before anything of a call is opened", async () => {
    const error = await refusal(place, { path: "none.png", operations: [{ op: "flatten" }] })
    expect(error).toMatchObject({ code: "invalid_argument", message: "Operation 1 (flatten) needs `color`." })
  })
})
