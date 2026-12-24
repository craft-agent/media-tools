import { describe, expect, test } from "bun:test"
import type { ImageAlpha, ImageBox, ImageReadInput } from "./schemas"
import { thresholdsOf, type Measured } from "./thresholds"

/** A call that gives these arguments beside those every call has. */
const call = (more: Partial<ImageReadInput>): ImageReadInput => ({ method: "measure", path: "picture.png", ...more })

/** A box with these margins and this offset, whose place and size no threshold reads. */
const boxWith = (margins: ImageBox["margins"], offset: ImageBox["offset"] = { x: 0, y: 0 }): ImageBox => ({
  x: margins.left,
  y: margins.top,
  width: 1,
  height: 1,
  margins,
  offset,
})

/** The alpha of a picture whose pixels were read, with what a test says of its boxes. */
const alphaWith = (more: Partial<ImageAlpha>): ImageAlpha => ({
  transparent: 0,
  partial: 0,
  opaque: 1,
  mean: 255,
  ...more,
})

/** The box the tests of the whole list are held against. */
const BOX = boxWith({ left: 5, top: 4, right: 6, bottom: 7 }, { x: 2, y: -1 })

/** What was measured of a picture whose pixels were read. */
const MEASURED: Measured = {
  size_bytes: 100,
  alpha: alphaWith({ box: BOX }),
  key_colors: [
    { hex: "#00ff00", tolerance: 0, opaque: 3, partial: 2, first: [] },
    { hex: "#ff0000", tolerance: 0, opaque: 1, partial: 0, first: [] },
    { hex: "#0000ff", tolerance: 0, opaque: 0, partial: 7, first: [] },
  ],
  palette: { tolerance: 0, distance: "largest_channel_difference", off: { opaque: 4, partial: 6 } },
  contrast: {
    method: "wcag_2",
    hex: "#c85028",
    against: [
      { backdrop: "#ffffff", ratio: 4.531 },
      { backdrop: "#000000", ratio: 4.633 },
    ],
  },
}

/** A call that gives every threshold. */
const EVERY = call({
  max_size_bytes: 100,
  min_margin: 4,
  max_offset: 2,
  key_colors: [{ hex: "#00FF00", max_pixels: 5 }, { hex: "#ff0000" }, { hex: "#0000FF", max_pixels: 6 }],
  palette: { colors: ["#000000"], max_off: 10 },
  backdrops: ["#FFFFFF", "#000000"],
  min_contrast: 4.6,
})

describe("the thresholds of a call that gives none", () => {
  test("are no list", () => {
    expect(thresholdsOf(call({}), MEASURED)).toBeUndefined()
  })

  test("are no list where it gives key colors, a palette and backdrops with no threshold", () => {
    const args = call({ key_colors: [{ hex: "#00ff00" }], palette: { colors: ["#000000"] }, backdrops: ["#ffffff"] })
    expect(thresholdsOf(args, MEASURED)).toBeUndefined()
  })
})

describe("a threshold named max", () => {
  test.each([
    [101, true],
    [100, true],
    [99, false],
  ])("of a size given as %d is met: %p", (given, met) => {
    expect(thresholdsOf(call({ max_size_bytes: given }), MEASURED)).toEqual([
      { name: "max_size_bytes", given, measured: 100, met },
    ])
  })

  test.each([
    [3, true],
    [2, true],
    [1, false],
  ])("of an offset given as %d is met: %p", (given, met) => {
    expect(thresholdsOf(call({ max_offset: given }), MEASURED)).toEqual([
      { name: "max_offset", of: "box", given, measured: 2, met },
    ])
  })

  test.each([
    [6, true],
    [5, true],
    [4, false],
  ])("of a key color's pixels given as %d is met: %p", (given, met) => {
    const args = call({ key_colors: [{ hex: "#00ff00", max_pixels: given }] })
    expect(thresholdsOf(args, MEASURED)).toEqual([
      { name: "key_colors.max_pixels", of: "#00ff00", given, measured: 5, met },
    ])
  })

  test.each([
    [11, true],
    [10, true],
    [9, false],
  ])("of the pixels off a palette given as %d is met: %p", (given, met) => {
    const args = call({ palette: { colors: ["#000000"], max_off: given } })
    expect(thresholdsOf(args, MEASURED)).toEqual([{ name: "palette.max_off", given, measured: 10, met }])
  })
})

describe("a threshold named min", () => {
  test.each([
    [3, true],
    [4, true],
    [5, false],
  ])("of a margin given as %d is met: %p", (given, met) => {
    expect(thresholdsOf(call({ min_margin: given }), MEASURED)).toEqual([
      { name: "min_margin", of: "box", given, measured: 4, met },
    ])
  })

  test.each([
    [4.53, true],
    [4.531, true],
    [4.532, false],
  ])("of a contrast given as %d is met: %p", (given, met) => {
    const args = call({ backdrops: ["#ffffff", "#000000"], min_contrast: given })
    expect(thresholdsOf(args, MEASURED)?.[0]).toEqual({
      name: "min_contrast",
      of: "#ffffff",
      given,
      measured: 4.531,
      met,
    })
  })
})

describe("what a threshold on the box is held against", () => {
  test.each([
    ["left", { left: 1, top: 2, right: 3, bottom: 4 }],
    ["top", { left: 2, top: 1, right: 3, bottom: 4 }],
    ["right", { left: 2, top: 3, right: 1, bottom: 4 }],
    ["bottom", { left: 2, top: 3, right: 4, bottom: 1 }],
  ])("is the least margin, where it is the %s one", (_side, margins) => {
    const measured = { size_bytes: 1, alpha: alphaWith({ box: boxWith(margins) }) }
    expect(thresholdsOf(call({ min_margin: 2 }), measured)).toEqual([
      { name: "min_margin", of: "box", given: 2, measured: 1, met: false },
    ])
  })

  test.each([
    [{ x: -3.5, y: 1 }, 3.5],
    [{ x: 1, y: -2.5 }, 2.5],
    [{ x: 1.5, y: 4 }, 4],
  ])("is the larger of the offsets %j by their absolute values", (offset, larger) => {
    const measured = { size_bytes: 1, alpha: alphaWith({ box: boxWith(BOX.margins, offset) }) }
    expect(thresholdsOf(call({ max_offset: 2 }), measured)).toEqual([
      { name: "max_offset", of: "box", given: 2, measured: larger, met: false },
    ])
  })

  test("is box_at_least where the call gives alpha_at_least, and box otherwise", () => {
    const reaching = boxWith({ left: 8, top: 9, right: 10, bottom: 11 }, { x: 0.5, y: 0 })
    const measured = { size_bytes: 1, alpha: alphaWith({ box: BOX, box_at_least: { ...reaching, alpha: 128 } }) }
    const thresholds = { min_margin: 1, max_offset: 5 }
    expect(thresholdsOf(call({ ...thresholds, alpha_at_least: 128 }), measured)).toEqual([
      { name: "min_margin", of: "box_at_least", given: 1, measured: 8, met: true },
      { name: "max_offset", of: "box_at_least", given: 5, measured: 0.5, met: true },
    ])
    expect(thresholdsOf(call(thresholds), measured)).toEqual([
      { name: "min_margin", of: "box", given: 1, measured: 4, met: true },
      { name: "max_offset", of: "box", given: 5, measured: 2, met: true },
    ])
  })

  test("is not given where the box is absent, with the box's own reason", () => {
    const absent = { box: "No box.", box_at_least: "No box of that alpha." }
    const measured = { size_bytes: 1, alpha: alphaWith({ absent }) }
    expect(thresholdsOf(call({ min_margin: 0, max_offset: 0 }), measured)).toEqual([
      { name: "min_margin", of: "box", given: 0, absent: { measured: "No box." } },
      { name: "max_offset", of: "box", given: 0, absent: { measured: "No box." } },
    ])
    expect(thresholdsOf(call({ min_margin: 0, alpha_at_least: 255 }), measured)).toEqual([
      { name: "min_margin", of: "box_at_least", given: 0, absent: { measured: "No box of that alpha." } },
    ])
  })
})

describe("the thresholds of key colors and backdrops", () => {
  test("are of the key colors that have max_pixels, in the call's order and in lowercase", () => {
    const { key_colors } = EVERY
    expect(thresholdsOf(call({ key_colors }), MEASURED)).toEqual([
      { name: "key_colors.max_pixels", of: "#00ff00", given: 5, measured: 5, met: true },
      { name: "key_colors.max_pixels", of: "#0000ff", given: 6, measured: 7, met: false },
    ])
  })

  test("are one for each backdrop, with the reason where there is no contrast", () => {
    const measured: Measured = { size_bytes: 1, alpha: alphaWith({}), absent: { contrast: "No contrast." } }
    expect(thresholdsOf(call({ backdrops: ["#FFFFFF", "#000000"], min_contrast: 3 }), measured)).toEqual([
      { name: "min_contrast", of: "#ffffff", given: 3, absent: { measured: "No contrast." } },
      { name: "min_contrast", of: "#000000", given: 3, absent: { measured: "No contrast." } },
    ])
  })
})

describe("the whole list of thresholds", () => {
  test("is every answer in the order of the size, the box, the key colors, the palette and the backdrops", () => {
    expect(thresholdsOf(EVERY, MEASURED)).toEqual([
      { name: "max_size_bytes", given: 100, measured: 100, met: true },
      { name: "min_margin", of: "box", given: 4, measured: 4, met: true },
      { name: "max_offset", of: "box", given: 2, measured: 2, met: true },
      { name: "key_colors.max_pixels", of: "#00ff00", given: 5, measured: 5, met: true },
      { name: "key_colors.max_pixels", of: "#0000ff", given: 6, measured: 7, met: false },
      { name: "palette.max_off", given: 10, measured: 10, met: true },
      { name: "min_contrast", of: "#ffffff", given: 4.6, measured: 4.531, met: false },
      { name: "min_contrast", of: "#000000", given: 4.6, measured: 4.633, met: true },
    ])
  })

  test("answers the size alone where the pixels were not read, and every other with that reason", () => {
    const absent = { measured: "The pixels were not read." }
    expect(thresholdsOf(EVERY, { size_bytes: 101 })).toEqual([
      { name: "max_size_bytes", given: 100, measured: 101, met: false },
      { name: "min_margin", of: "box", given: 4, absent },
      { name: "max_offset", of: "box", given: 2, absent },
      { name: "key_colors.max_pixels", of: "#00ff00", given: 5, absent },
      { name: "key_colors.max_pixels", of: "#0000ff", given: 6, absent },
      { name: "palette.max_off", given: 10, absent },
      { name: "min_contrast", of: "#ffffff", given: 4.6, absent },
      { name: "min_contrast", of: "#000000", given: 4.6, absent },
    ])
  })
})
