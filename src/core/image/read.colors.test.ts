import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { Buffer } from "node:buffer"
import { readFileSync } from "node:fs"
import { putBytes } from "../file/file.testing"
import { framePlanesPath, pictureOf, pngOf, printing } from "../pixels/pixels.testing"
import { makePlace, type Place } from "../programs/programs.testing"
import { read, readFrame, refusal } from "./read.testing"

/** The place a test runs in. */
let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => place.remove())

/** Puts a picture of this module's own fixtures, which the README there describes, into the place. */
const kept = (name: string) =>
  putBytes(place, name, new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url))))

/** The color of the subject of the cutout, as a result lists it over its opaque pixels. */
const SUBJECT_COLOR = { hex: "#c85028", pixels: 112 }

/** The colors of the stripes of `palette.png`, from the left. */
const STRIPES = ["#102030", "#405060", "#708090", "#a0b0c0"]

describe("what is left of a key color in a picture", () => {
  /** What the three opaque pixels of the ground's color in `residue.png` give. */
  const EXACTLY = {
    hex: "#00ff00",
    tolerance: 0,
    opaque: 3,
    partial: 0,
    box: {
      x: 7,
      y: 5,
      width: 6,
      height: 5,
      margins: { left: 7, top: 5, right: 12, bottom: 6 },
      offset: { x: -2.5, y: -0.5 },
    },
    first: [
      { x: 7, y: 5 },
      { x: 8, y: 5 },
      { x: 12, y: 9 },
    ],
  }

  test("is the pixels that show and have it, and none of the fully transparent ones that hold it", async () => {
    const result = await read(place, { path: kept("residue.png"), key_colors: [{ hex: "#00FF00" }] })
    expect(result.key_colors).toEqual([EXACTLY])
    expect(result.colors).toEqual({
      distinct: 2,
      list: [
        { hex: "#c85028", pixels: 109 },
        { hex: "#00ff00", pixels: 3 },
      ],
    })
    expect([result.cut, result.absent]).toEqual([undefined, undefined])
  })

  test("takes in the partly transparent pixel four levels off at a tolerance of 4, and not at 3", async () => {
    const path = kept("residue.png")
    const under = await read(place, { path, key_colors: [{ hex: "#00ff00", tolerance: 3 }] })
    expect(under.key_colors).toEqual([{ ...EXACTLY, tolerance: 3 }])
    const within = await read(place, { path, key_colors: [{ hex: "#00ff00", tolerance: 4 }] })
    expect(within.key_colors).toEqual([
      {
        hex: "#00ff00",
        tolerance: 4,
        opaque: 3,
        partial: 1,
        box: {
          x: 7,
          y: 2,
          width: 6,
          height: 8,
          margins: { left: 7, top: 2, right: 12, bottom: 6 },
          offset: { x: -2.5, y: -2 },
        },
        first: [{ x: 10, y: 2 }, ...EXACTLY.first],
      },
    ])
  })
})

describe("a picture held against the palette a call gives", () => {
  /** What the one pixel off the stripes of `palette.png` gives. */
  const FURTHEST = { distance: 9, x: 5, y: 3, hex: "#79808d" }

  test("is measured with its colors", async () => {
    const result = await read(place, { path: kept("palette.png"), palette: { colors: STRIPES } })
    expect(result.colors).toEqual({
      distinct: 5,
      list: [
        { hex: "#102030", pixels: 12 },
        { hex: "#405060", pixels: 12 },
        { hex: "#a0b0c0", pixels: 12 },
        { hex: "#708090", pixels: 11 },
        { hex: "#79808d", pixels: 1 },
      ],
    })
    expect(result.palette).toEqual({
      tolerance: 0,
      distance: "largest_channel_difference",
      off: { opaque: 1, partial: 0 },
      largest: FURTHEST,
    })
  })

  test.each([
    [8, 1],
    [9, 0],
  ])("counts at a tolerance of %d that many pixels off, with the same furthest one", async (tolerance, opaque) => {
    const result = await read(place, { path: kept("palette.png"), palette: { colors: STRIPES, tolerance } })
    expect(result.palette).toMatchObject({ tolerance, off: { opaque, partial: 0 }, largest: FURTHEST })
  })
})

describe("the contrast of a picture's most common opaque color", () => {
  test("is its ratio to each backdrop, in the order given", async () => {
    const result = await read(place, { path: kept("cutout.png"), backdrops: ["#FFFFFF", "#000000"] })
    expect(result.contrast).toEqual({
      method: "wcag_2",
      hex: "#c85028",
      against: [
        { backdrop: "#ffffff", ratio: 4.531 },
        { backdrop: "#000000", ratio: 4.633 },
      ],
    })
    expect(result.absent).toBeUndefined()
  })

  test("is of the most common of several colors, and of the lowest of those as common", async () => {
    // The subject's color is in 109 opaque pixels of `residue.png`, and the ground's in 3.
    const left = await read(place, { path: kept("residue.png"), backdrops: ["#ffffff"] })
    expect(left.contrast).toMatchObject({ hex: "#c85028", against: [{ backdrop: "#ffffff", ratio: 4.531 }] })
    // Three stripes of `palette.png` have 12 pixels each, and the first of them the lowest color.
    const stripes = await read(place, { path: kept("palette.png"), backdrops: ["#ffffff", "#000000"] })
    expect(stripes.contrast).toMatchObject({
      hex: "#102030",
      against: [
        { backdrop: "#ffffff", ratio: 16.518 },
        { backdrop: "#000000", ratio: 1.271 },
      ],
    })
  })

  test("is still of that color where the colors are cut to one", async () => {
    const result = await read(place, { path: kept("residue.png"), backdrops: ["#ffffff"], limit: 1 })
    expect(result.contrast).toMatchObject({ hex: "#c85028", against: [{ backdrop: "#ffffff", ratio: 4.531 }] })
    expect(result.cut).toEqual({ "colors.list": 1 })
  })
})

describe("the lists of colors a limit cuts", () => {
  test("are the most common colors, with how many are left out", async () => {
    const result = await read(place, { path: kept("palette.png"), limit: 2 })
    expect(result.colors).toEqual({
      distinct: 5,
      list: [
        { hex: "#102030", pixels: 12 },
        { hex: "#405060", pixels: 12 },
      ],
    })
    expect(result.cut).toEqual({ "colors.list": 3 })
  })

  test("are the places of each key color, with the counts whole", async () => {
    const key_colors = [{ hex: "#c85028" }, { hex: "#00ff00", tolerance: 0 }]
    const result = await read(place, { path: kept("cutout.png"), key_colors, limit: 5 })
    expect(result.key_colors?.[0]).toMatchObject({ opaque: 112, partial: 48 })
    expect(result.key_colors?.[0]?.first).toEqual([3, 4, 5, 6, 7].map((x) => ({ x, y: 2 })))
    expect(result.key_colors?.[1]).toEqual({
      hex: "#00ff00",
      tolerance: 0,
      opaque: 0,
      partial: 0,
      first: [],
      absent: { box: "No pixel that shows matches the color." },
    })
    expect(result.cut).toEqual({ "key_colors.first": 155 })
  })

  test("count what is left out of every key color's places as one list", async () => {
    // Of the subject, 156 pixels have the first color and 3 the second.
    const key_colors = [{ hex: "#c85028" }, { hex: "#00ff00" }]
    const result = await read(place, { path: kept("residue.png"), key_colors, limit: 1 })
    expect(result.cut).toEqual({ "colors.list": 1, "key_colors.first": 157 })
  })
})

describe("the ends of what a measure of a color can give", () => {
  test("are a distance of 255 for a partly transparent pixel, which is furthest off like an opaque one", async () => {
    const path = putBytes(place, "faint.png", pngOf(pictureOf(2, ["000000ff", "ffffff01"])))
    expect((await read(place, { path, palette: { colors: ["#000000"] } })).palette).toEqual({
      tolerance: 0,
      distance: "largest_channel_difference",
      off: { opaque: 0, partial: 1 },
      largest: { distance: 255, x: 1, y: 0, hex: "#ffffff" },
    })
  })

  test("are a contrast of 21 against black for white, and of 1 against itself", async () => {
    const path = putBytes(place, "white.png", pngOf(pictureOf(1, ["ffffffff"])))
    expect((await read(place, { path, backdrops: ["#000000", "#ffffff"] })).contrast).toEqual({
      method: "wcag_2",
      hex: "#ffffff",
      against: [
        { backdrop: "#000000", ratio: 21 },
        { backdrop: "#ffffff", ratio: 1 },
      ],
    })
  })
})

describe("a result of more bytes than one may take", () => {
  /** The lines a decoder says in this test, and the most a list of a result holds. */
  const LINES = 200

  /** A line of shell that says that many lines of 190 characters and more on the error output, each another. */
  const saying = `i=0; while [ $i -lt ${LINES} ]; do printf '%s %0190d\\n' $i 0 >&2; i=$((i+1)); done`

  test("is cut to them: what a program said first, with every list's count of what is left out", async () => {
    // Every pixel of the 273 is within 255 levels of each of eight colors, so each has 200 places to give.
    const key_colors = Array.from({ length: 8 }, (_, level) => ({
      hex: `#0${level}0${level}0${level}`,
      tolerance: 255,
    }))
    const decode = `${saying}; ${printing(framePlanesPath("jpeg-420.jpg"))}`
    const result = await readFrame(place, "jpeg-420.jpg", { decode }, { key_colors, limit: LINES })
    expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThanOrEqual(65_536)
    // The limit alone leaves all 200 lines: fewer are left only for the bytes.
    expect(result.reported.length).toBeLessThan(LINES)
    expect(result.reported.length + (result.cut?.reported ?? 0)).toBe(LINES)
    const places = result.key_colors!.map(({ opaque, partial, first }) => [opaque + partial, first.length])
    expect(places.map(([matching]) => matching)).toEqual(new Array(8).fill(273))
    const left = places.reduce((sum, [matching, given]) => sum + matching! - given!, 0)
    expect(result.cut?.["key_colors.first"]).toBe(left)
    expect(result.colors!.list.length + (result.cut?.["colors.list"] ?? 0)).toBe(result.colors!.distinct)
  })
})

describe("a picture that is fully transparent", () => {
  /** A picture of two pixels that show nothing, whatever color they hold. */
  const clear = () => putBytes(place, "clear.png", pngOf(pictureOf(2, ["ffffff00", "00000000"])))

  test("has no color, and no contrast, with the reason", async () => {
    const result = await read(place, { path: clear(), backdrops: ["#ffffff"] })
    expect(result.colors).toEqual({ distinct: 0, list: [] })
    expect(result).not.toHaveProperty("contrast")
    expect(result.absent).toEqual({ contrast: "No pixel is opaque, so the picture has no most common opaque color." })
    expect(await read(place, { path: clear() })).not.toHaveProperty("absent")
  })

  test("has nothing off a palette and no furthest pixel, with the reason", async () => {
    const result = await read(place, { path: clear(), palette: { colors: ["#102030"], tolerance: 2 } })
    expect(result.palette).toEqual({
      tolerance: 2,
      distance: "largest_channel_difference",
      off: { opaque: 0, partial: 0 },
      absent: { largest: "Every pixel is fully transparent." },
    })
  })

  test("has nothing left of a key color it holds, and no box, with the reason", async () => {
    const result = await read(place, { path: clear(), key_colors: [{ hex: "#FFFFFF" }] })
    expect(result.key_colors).toEqual([
      {
        hex: "#ffffff",
        tolerance: 0,
        opaque: 0,
        partial: 0,
        first: [],
        absent: { box: "No pixel that shows matches the color." },
      },
    ])
  })
})

describe("the colors of a decoded frame", () => {
  test("are those of its opaque pixels, whatever the decoder gives as the color of the others", async () => {
    // The decoder gives the 228 fully transparent pixels as white.
    const result = await readFrame(place, "gif-part-clear.gif", {}, { key_colors: [{ hex: "#ffffff" }] })
    expect(result.colors).toEqual({
      distinct: 3,
      list: [
        { hex: "#00a05a", pixels: 16 },
        { hex: "#c85028", pixels: 15 },
        { hex: "#faf00a", pixels: 14 },
      ],
    })
    expect(result.key_colors?.[0]).toMatchObject({ opaque: 0, partial: 0, first: [] })
  })

  test("are not measured where the pixels were not read", async () => {
    const args = { key_colors: [{ hex: "#ffffff" }], palette: { colors: ["#ffffff"] }, backdrops: ["#ffffff"] }
    const result = await readFrame(place, "gif-part-clear.gif", { decode: false }, args)
    expect(result.not_run).toMatchObject([{ what: "pixels", reason: "program_missing" }])
    for (const measure of ["colors", "key_colors", "palette", "contrast", "absent"]) {
      expect(result).not.toHaveProperty(measure)
    }
  })
})

describe("a call the image read refuses for its colors", () => {
  /** A picture the read would measure, were the arguments ones it takes. */
  const dot = () => putBytes(place, "dot.png", pngOf(pictureOf(1, ["000000ff"])))

  /** What the refusal of an argument says, up to what is wrong with it. */
  const refused = (argument: string) => ({
    code: "invalid_argument",
    message: expect.stringContaining(`Invalid arguments for media_image_read: ${argument}: `),
  })

  test("says which color is none written as #rrggbb", async () => {
    expect(await refusal(place, { path: dot(), key_colors: [{ hex: "#12345" }] })).toMatchObject({
      code: "invalid_argument",
      message: "Invalid arguments for media_image_read: key_colors.0.hex: is no color written as #rrggbb",
    })
  })

  test.each(["#12345", "red", "#12345g"])("is one that gives %s as a color", async (color) => {
    const path = dot()
    expect(await refusal(place, { path, key_colors: [{ hex: color }] })).toMatchObject(refused("key_colors.0.hex"))
    expect(await refusal(place, { path, palette: { colors: [color] } })).toMatchObject(refused("palette.colors.0"))
    expect(await refusal(place, { path, backdrops: [color] })).toMatchObject(refused("backdrops.0"))
  })

  /** The arguments that give each list of colors a length. */
  const listsOf = (keys: number, colors: number, backdrops: number) => ({
    key_colors: { key_colors: new Array(keys).fill({ hex: "#000000" }) },
    "palette.colors": { palette: { colors: new Array(colors).fill("#000000") } },
    backdrops: { backdrops: new Array(backdrops).fill("#000000") },
  })

  test("takes the most colors of each list, and the largest tolerance", async () => {
    const path = dot()
    for (const args of Object.values(listsOf(8, 256, 16))) {
      expect(await read(place, { path, ...args })).toHaveProperty("colors")
    }
    const key_colors = [{ hex: "#ffffff", tolerance: 255 }]
    expect((await read(place, { path, key_colors })).key_colors?.[0]?.opaque).toBe(1)
  })

  test.each([
    ["more", listsOf(9, 257, 17)],
    ["fewer", listsOf(0, 0, 0)],
  ])("is one that gives %s colors than a list takes", async (_how, lists) => {
    const path = dot()
    for (const [argument, args] of Object.entries(lists)) {
      expect(await refusal(place, { path, ...args })).toMatchObject(refused(argument))
    }
  })

  test.each([256, -1, 1.5])("is one that gives a tolerance of %d", async (tolerance) => {
    const path = dot()
    const key_colors = [{ hex: "#000000", tolerance }]
    expect(await refusal(place, { path, key_colors })).toMatchObject(refused("key_colors.0.tolerance"))
    const palette = { colors: ["#000000"], tolerance }
    expect(await refusal(place, { path, palette })).toMatchObject(refused("palette.tolerance"))
  })

  test("is one with a key it does not have in a key color or a palette", async () => {
    const path = dot()
    expect(await refusal(place, { path, key_colors: [{ hex: "#000000", name: "x" }] })).toMatchObject({
      code: "invalid_argument",
      message: "Invalid arguments for media_image_read: key_colors.0.name: unknown argument",
    })
    expect(await refusal(place, { path, palette: { colors: ["#000000"], name: "x" } })).toMatchObject({
      code: "invalid_argument",
      message: "Invalid arguments for media_image_read: palette.name: unknown argument",
    })
  })
})
