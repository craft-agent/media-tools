import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { putBytes } from "../file/file.testing"
import { framePicture, pictureOf, pngOf } from "../pixels/pixels.testing"
import { makePlace, type Place } from "../programs/programs.testing"
import { STRIPES, putKept, read, readFrame, refusal } from "./read.testing"

/** The place a test runs in. */
let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => place.remove())

/** Puts a picture of this module's own fixtures into the place of the test. */
const kept = (name: string) => putKept(place, name)

describe("the thresholds on a file's size and where its subject sits", () => {
  test("are met by the numbers that equal them", async () => {
    const args = { max_size_bytes: 103, min_margin: 2, max_offset: 1.5 }
    const result = await read(place, { path: kept("cutout.png"), ...args })
    expect(result.thresholds).toEqual([
      { name: "max_size_bytes", given: 103, measured: 103, met: true },
      { name: "min_margin", of: "box", given: 2, measured: 2, met: true },
      { name: "max_offset", of: "box", given: 1.5, measured: 1.5, met: true },
    ])
  })

  test("are not met by the same numbers where each asks for more", async () => {
    const args = { max_size_bytes: 102, min_margin: 3, max_offset: 1 }
    const result = await read(place, { path: kept("cutout.png"), ...args })
    expect(result.thresholds).toEqual([
      { name: "max_size_bytes", given: 102, measured: 103, met: false },
      { name: "min_margin", of: "box", given: 3, measured: 2, met: false },
      { name: "max_offset", of: "box", given: 1, measured: 1.5, met: false },
    ])
  })

  test("hold the box of the pixels of at least the alpha a call gives", async () => {
    const result = await read(place, { path: kept("cutout.png"), alpha_at_least: 255, min_margin: 3 })
    expect(result.thresholds).toEqual([{ name: "min_margin", of: "box_at_least", given: 3, measured: 3, met: true }])
  })
})

describe("the thresholds on the colors of a picture", () => {
  test("answer each key color that has one, with the pixels that show and match it", async () => {
    const key_colors = [
      { hex: "#00FF00", max_pixels: 0 },
      { hex: "#c85028" },
      { hex: "#00ff00", tolerance: 4, max_pixels: 4 },
    ]
    const result = await read(place, { path: kept("residue.png"), key_colors })
    expect(result.thresholds).toEqual([
      { name: "key_colors.max_pixels", of: "#00ff00", given: 0, measured: 3, met: false },
      { name: "key_colors.max_pixels", of: "#00ff00", given: 4, measured: 4, met: true },
    ])
  })

  test.each([
    [0, 0, 1, false],
    [0, 1, 1, true],
    [9, 0, 0, true],
  ])("count at a tolerance of %d against %d off the palette", async (tolerance, max_off, measured, met) => {
    const palette = { colors: STRIPES, tolerance, max_off }
    const result = await read(place, { path: kept("palette.png"), palette })
    expect(result.thresholds).toEqual([{ name: "palette.max_off", given: max_off, measured, met }])
  })

  test.each([
    [4.6, false],
    [4.531, true],
  ])("hold each ratio against a contrast of %d", async (min_contrast, first) => {
    const args = { backdrops: ["#FFFFFF", "#000000"], min_contrast }
    const result = await read(place, { path: kept("cutout.png"), ...args })
    expect(result.thresholds).toEqual([
      { name: "min_contrast", of: "#ffffff", given: min_contrast, measured: 4.531, met: first },
      { name: "min_contrast", of: "#000000", given: min_contrast, measured: 4.633, met: true },
    ])
  })
})

describe("a threshold whose number was not taken", () => {
  test("has the reason, and no verdict, for a picture that is fully transparent", async () => {
    const path = putBytes(place, "clear.png", pngOf(pictureOf(2, ["ffffff00", "00000000"])))
    const args = { min_margin: 1, max_offset: 0, backdrops: ["#ffffff"], min_contrast: 3 }
    const result = await read(place, { path, ...args })
    const clear = { measured: "Every pixel is fully transparent." }
    const opaque = { measured: "No pixel is opaque, so the picture has no most common opaque color." }
    expect(result.thresholds).toEqual([
      { name: "min_margin", of: "box", given: 1, absent: clear },
      { name: "max_offset", of: "box", given: 0, absent: clear },
      { name: "min_contrast", of: "#ffffff", given: 3, absent: opaque },
    ])
    const keys = Object.keys(result)
    expect(keys.slice(keys.indexOf("thresholds"), keys.indexOf("reported"))).toEqual(["thresholds", "absent"])
  })

  test("has the reason where the pixels were not read, and the size is answered all the same", async () => {
    const args = { max_size_bytes: 1, min_margin: 0 }
    const result = await readFrame(place, "jpeg-420.jpg", { decode: false }, args)
    expect(result.thresholds).toEqual([
      { name: "max_size_bytes", given: 1, measured: framePicture("jpeg-420.jpg").length, met: false },
      { name: "min_margin", of: "box", given: 0, absent: { measured: "The pixels were not read." } },
    ])
  })
})

describe("a call with no threshold", () => {
  test("is answered with no list of them", async () => {
    const result = await read(place, { path: kept("cutout.png"), backdrops: ["#ffffff"] })
    expect(result).not.toHaveProperty("thresholds")
  })
})

describe("a call the image read refuses for its thresholds", () => {
  test("is one that gives min_contrast and no backdrops", async () => {
    expect(await refusal(place, { path: kept("cutout.png"), min_contrast: 3 })).toMatchObject({
      code: "invalid_argument",
      message: "min_contrast is held against the contrast that backdrops ask for, and the call gives no backdrops.",
    })
  })

  test.each<[argument: string, args: Record<string, unknown>]>([
    ["min_contrast", { backdrops: ["#ffffff"], min_contrast: 0.5 }],
    ["min_contrast", { backdrops: ["#ffffff"], min_contrast: 22 }],
    ["min_margin", { min_margin: -1 }],
    ["min_margin", { min_margin: 1.5 }],
    ["max_offset", { max_offset: -1 }],
    ["max_size_bytes", { max_size_bytes: -1 }],
    ["max_size_bytes", { max_size_bytes: 1.5 }],
    ["key_colors.0.max_pixels", { key_colors: [{ hex: "#000000", max_pixels: -1 }] }],
    ["palette.max_off", { palette: { colors: ["#000000"], max_off: 1.5 } }],
  ])("is one with a %s out of its range: %j", async (argument, args) => {
    expect(await refusal(place, { path: kept("cutout.png"), ...args })).toMatchObject({
      code: "invalid_argument",
      message: expect.stringContaining(`Invalid arguments for media_image_read: ${argument}: `),
    })
  })
})
