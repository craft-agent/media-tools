import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { fixture as headerFixture, be, bytesOf, put, putBytes } from "../file/file.testing"
import { fixture, chunk, parts, png, pngOf } from "../pixels/pixels.testing"
import { ALPHA, RGBA_BYTES } from "../pixels/rgba"
import { contextOf, makePlace, type Place } from "../programs/programs.testing"
import { measureImage } from "./measure"
import { read, refusal } from "./read.testing"
import { NO_PIXELS_NOTE, PACKAGE_NOTE, imageReadOutput } from "./schemas"

/** The place a test runs in. */
let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => place.remove())

/** The picture of this module's own fixtures, which the README there describes. */
const CUTOUT = new Uint8Array(readFileSync(new URL("./fixtures/cutout.png", import.meta.url)))

/** The box of the whole subject of the cutout, with its partly transparent edge. */
const SUBJECT = {
  x: 3,
  y: 2,
  width: 16,
  height: 10,
  margins: { left: 3, top: 2, right: 6, bottom: 4 },
  offset: { x: -1.5, y: -1 },
}

/** The box of the opaque pixels of the cutout, inside that edge. */
const OPAQUE_INSIDE = {
  x: 4,
  y: 3,
  width: 14,
  height: 8,
  margins: { left: 4, top: 3, right: 7, bottom: 5 },
  offset: { x: -1.5, y: -1 },
}

/** A picture of `width` by `height` pixels, fully transparent but for those given by their number. */
function pictureWith(width: number, height: number, alphas: Readonly<Record<number, number>> = {}): Uint8Array {
  const data = new Uint8Array(width * height * RGBA_BYTES)
  for (const [pixel, alpha] of Object.entries(alphas)) data[Number(pixel) * RGBA_BYTES + ALPHA] = alpha
  return pngOf({ width, height, data })
}

describe("what the image read measures of a PNG", () => {
  test("is every count of the kept cutout, with no program", async () => {
    const path = putBytes(place, "cutout.png", CUTOUT)
    expect(await read(place, { path })).toEqual({
      report_version: 1,
      method: "measure",
      path,
      kind: "png",
      size_bytes: CUTOUT.length,
      width: 25,
      height: 16,
      pixels: { count: 400, decoded_by: "package", frame: "still" },
      alpha: { transparent: 240, partial: 48, opaque: 112, mean: 86.76, box: SUBJECT },
      colors: { distinct: 1, list: [{ hex: "#c85028", pixels: 112 }] },
      reported: [],
      programs: [],
      failed: [],
      not_run: [],
      note: PACKAGE_NOTE,
    })
  })

  test("adds the box of the pixels of at least the alpha a call gives", async () => {
    const path = putBytes(place, "cutout.png", CUTOUT)
    const opaque = await read(place, { path, alpha_at_least: 255 })
    expect(opaque.alpha?.box).toEqual(SUBJECT)
    expect(opaque.alpha?.box_at_least).toEqual({ ...OPAQUE_INSIDE, alpha: 255 })
    expect((await read(place, { path, alpha_at_least: 128 })).alpha?.box_at_least).toEqual({ ...SUBJECT, alpha: 128 })
  })

  test("is no box of a picture that is fully transparent, with the reason", async () => {
    const path = putBytes(place, "clear.png", pictureWith(3, 2))
    expect((await read(place, { path })).alpha).toEqual({
      transparent: 6,
      partial: 0,
      opaque: 0,
      mean: 0,
      absent: { box: "Every pixel is fully transparent." },
    })
  })

  test("is one pixel of a picture of one opaque pixel", async () => {
    const path = putBytes(place, "dot.png", pictureWith(1, 1, { 0: 255 }))
    const result = await read(place, { path })
    expect([result.width, result.height, result.pixels?.count]).toEqual([1, 1, 1])
    expect(result.alpha).toEqual({
      transparent: 0,
      partial: 0,
      opaque: 1,
      mean: 255,
      box: {
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        margins: { left: 0, top: 0, right: 0, bottom: 0 },
        offset: { x: 0, y: 0 },
      },
    })
  })

  test("is the box of a lone faint pixel in a corner", async () => {
    const path = putBytes(place, "faint.png", pictureWith(5, 4, { 19: 1 }))
    expect((await read(place, { path })).alpha).toEqual({
      transparent: 19,
      partial: 1,
      opaque: 0,
      mean: 0.05,
      box: {
        x: 4,
        y: 3,
        width: 1,
        height: 1,
        margins: { left: 4, top: 3, right: 0, bottom: 0 },
        offset: { x: 2, y: 1.5 },
      },
    })
  })

  test("says that each sample of 16 bits was read by its upper byte", async () => {
    const path = putBytes(place, "rgba16.png", fixture("rgba16.png"))
    expect((await read(place, { path })).pixels).toEqual({
      count: 63,
      decoded_by: "package",
      frame: "still",
      upper_byte: true,
    })
  })

  test("is the still picture of an animated PNG, with the frames its header counts", async () => {
    const path = put(place, "animated.png")
    expect((await read(place, { path })).pixels).toEqual({
      count: 240,
      decoded_by: "package",
      frame: "still",
      frames: 3,
    })
    const one = putBytes(place, "fallback.png", headerFixture("fallback.png"))
    expect((await read(place, { path: one })).pixels).toEqual({ count: 240, decoded_by: "package", frame: "still" })
  })
})

describe("a read the call has no time left for", () => {
  test.each(["still.png", "still.jpg"])("lists the pixels of %s as not run, with no program", async (name) => {
    const path = put(place, name)
    const result = await measureImage({ method: "measure", path }, contextOf(place), 0)
    expect(result.not_run).toEqual([
      {
        what: "pixels",
        reason: "time_limit",
        detail: "The call's time of 0 seconds passed before the picture's pixels were read.",
      },
    ])
    expect([result.width, result.height, result.pixels, result.alpha]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ])
    expect([result.programs, result.failed, result.note]).toEqual([[], [], NO_PIXELS_NOTE])
    // The result is one the tool can give: it fits the schema an entry point holds every result to.
    expect(imageReadOutput.parse(result)).toEqual(result)
  })
})

describe("a PNG the image read refuses", () => {
  test("is one whose picture data does not give its checksum", async () => {
    const file = fixture("rgba8.png")
    parts(file).find(({ type }) => type === "IDAT")!.data[10] ^= 0xff
    expect(await refusal(place, { path: putBytes(place, "damaged.png", file) })).toMatchObject({
      code: "invalid_argument",
      message: expect.stringContaining("The bytes of its IDAT chunk do not give the checksum the chunk ends with."),
    })
  })

  test("is one whose header gives more pixels than a read holds", async () => {
    const file = png([
      chunk("IHDR", bytesOf(be(8_000, 4), be(6_001, 4), 8, 6, 0, 0, 0)),
      chunk("IDAT", new Uint8Array(0)),
      chunk("IEND", new Uint8Array(0)),
    ])
    expect(await refusal(place, { path: putBytes(place, "large.png", file) })).toMatchObject({
      code: "invalid_argument",
      message: "The image has more than 48,000,000 pixels, the most a read holds whole.",
      details: { limit_pixels: 48_000_000 },
    })
  })
})
