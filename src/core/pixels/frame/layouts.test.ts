import { describe, expect, test } from "bun:test"
import { FRAME_WORDS } from "../pixels.testing"
import { colorSide, frameBytes, layoutOf, type FrameLayout, type FrameWords } from "./layouts"

/** Each layout by ffprobe's name for it, with the bytes a frame of 21 by 13 pixels takes. */
const LAYOUTS: [string, FrameLayout, number][] = [
  ["gray", { kind: "gray" }, 273],
  ["argb", { kind: "packed", order: { alpha: 0, red: 1, green: 2, blue: 3 } }, 1092],
  ["bgra", { kind: "packed", order: { blue: 0, green: 1, red: 2, alpha: 3 } }, 1092],
  ["gbrap", { kind: "planes", order: { green: 0, blue: 1, red: 2, alpha: 3 } }, 1092],
  ["yuvj444p", { kind: "luma_color", across: 1, down: 1, alpha: false, range: "full" }, 819],
  ["yuvj422p", { kind: "luma_color", across: 2, down: 1, alpha: false, range: "full" }, 559],
  ["yuvj420p", { kind: "luma_color", across: 2, down: 2, alpha: false, range: "full" }, 427],
  ["yuv420p", { kind: "luma_color", across: 2, down: 2, alpha: false, range: "limited" }, 427],
  ["yuva420p", { kind: "luma_color", across: 2, down: 2, alpha: true, range: "limited" }, 700],
]

/** The sentence for a word ffprobe gave of a layout that the package does not read it by. */
const stray = (what: string, word: string, layout: string) =>
  `ffprobe names the ${what} ${word} for the layout ${layout}, which the package does not read it by.`

describe("the layout ffprobe's words name", () => {
  test.each(LAYOUTS)("is read for %s", (name, layout) => {
    expect(layoutOf(FRAME_WORDS[name])).toEqual({ layout })
  })

  test("is of full range by a name with a j, and by the range a name without one is given", () => {
    const full: FrameLayout = { kind: "luma_color", across: 2, down: 2, alpha: false, range: "full" }
    expect(layoutOf({ layout: "yuvj420p", matrix: "bt470bg" })).toEqual({ layout: full })
    expect(layoutOf({ ...FRAME_WORDS.yuv420p, range: "pc" })).toEqual({ layout: full })
  })

  test.each(["yuv440p", "constructor", "toString"])("is unknown for the name %s", (layout) => {
    expect(layoutOf({ layout })).toEqual({
      unknown: `ffprobe names the layout ${layout}, which is none the package makes pixels of.`,
    })
  })

  test.each(["bt470bg", "smpte170m"])("takes the matrix %s, which is that of BT.601", (matrix) => {
    const layout: FrameLayout = { kind: "luma_color", across: 2, down: 2, alpha: false, range: "limited" }
    expect(layoutOf({ ...FRAME_WORDS.yuv420p, matrix })).toEqual({ layout })
  })

  test.each(LAYOUTS.filter(([name]) => ["argb", "bgra", "gbrap"].includes(name)))(
    "takes %s in full range",
    (name, layout) => {
      expect(layoutOf({ ...FRAME_WORDS[name], range: "pc" })).toEqual({ layout })
    },
  )

  test("is of full range for a layout with alpha that is given that range", () => {
    const layout: FrameLayout = { kind: "luma_color", across: 2, down: 2, alpha: true, range: "full" }
    expect(layoutOf({ ...FRAME_WORDS.yuva420p, range: "pc" })).toEqual({ layout })
  })

  test.each<[string, FrameLayout]>([
    ["yuvj420p", { kind: "luma_color", across: 2, down: 2, alpha: false, range: "full" }],
    ["yuv420p", { kind: "luma_color", across: 2, down: 2, alpha: false, range: "limited" }],
  ])("takes color of %s that ffprobe does not site", (name, layout) => {
    expect(layoutOf({ ...FRAME_WORDS[name], siting: "unspecified" })).toEqual({ layout })
  })

  test.each<[FrameWords, string]>([
    [{ ...FRAME_WORDS.yuvj420p, range: "tv" }, stray("range", "tv", "yuvj420p")],
    [{ ...FRAME_WORDS.gray, range: "tv" }, stray("range", "tv", "gray")],
    [{ ...FRAME_WORDS.argb, range: "tv" }, stray("range", "tv", "argb")],
    [{ ...FRAME_WORDS.bgra, range: "tv" }, stray("range", "tv", "bgra")],
    [{ ...FRAME_WORDS.gbrap, range: "tv" }, stray("range", "tv", "gbrap")],
    [{ ...FRAME_WORDS.argb, range: "jpeg" }, stray("range", "jpeg", "argb")],
    [{ ...FRAME_WORDS.argb, range: "constructor" }, stray("range", "constructor", "argb")],
    [{ layout: "yuv420p", matrix: "bt470bg" }, "ffprobe names no range for the layout yuv420p."],
    [{ layout: "yuv420p", range: "tv" }, "ffprobe names no matrix for the layout yuv420p."],
    [{ ...FRAME_WORDS.yuv420p, matrix: "bt709" }, stray("matrix", "bt709", "yuv420p")],
    [{ ...FRAME_WORDS.yuvj420p, siting: "left" }, stray("siting of color", "left", "yuvj420p")],
  ])("is not read of %o", (words, unknown) => {
    expect(layoutOf(words)).toEqual({ unknown })
  })

  test("takes any siting of color that is not halved", () => {
    const layout: FrameLayout = { kind: "luma_color", across: 1, down: 1, alpha: false, range: "full" }
    expect(layoutOf({ ...FRAME_WORDS.yuvj444p, siting: "left" })).toEqual({ layout })
  })
})

describe("the bytes of a frame", () => {
  test.each(LAYOUTS)("of %s at 21 by 13", (_, layout, bytes) => {
    expect(frameBytes(layout, 21, 13)).toBe(bytes)
  })

  test.each<[number, 1 | 2, number]>([
    [21, 2, 11],
    [13, 2, 7],
    [20, 2, 10],
    [1, 2, 1],
    [21, 1, 21],
  ])("has a plane of color %i pixels long, a sample for %i, of %i samples", (side, pixels, samples) => {
    expect(colorSide(side, pixels)).toBe(samples)
  })
})
