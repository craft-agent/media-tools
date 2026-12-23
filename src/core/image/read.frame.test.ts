import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { Buffer } from "node:buffer"
import { join } from "node:path"
import { NEWEST, fixture, putBytes, recordingPath } from "../file/file.testing"
import { expectedFrame, fakeFrame, framePicture, hexPixels, printing, type FakeFrame } from "../pixels/pixels.testing"
import { makePlace, type Place } from "../programs/programs.testing"
import { DEFAULT_LIMIT } from "../result"
import { read, readFrame, type How } from "./read.testing"
import { DECODER_NOTE, NO_PIXELS_NOTE, type ImageReadOutput } from "./schemas"

/** The place a test runs in, with its fakes of the programs. */
let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => place.remove())

/** Measures a kept frame fixture in the test's place. */
const measure = (name: string, how?: How, args?: Record<string, unknown>) => readFrame(place, name, how, args)

/** The colors a result must give of these pixels, by a count of this test's own. */
function colorsOf(data: Uint8Array): { hex: string; pixels: number }[] {
  const counts = new Map<string, number>()
  for (const pixel of hexPixels(data)) {
    if (!pixel.endsWith("ff")) continue
    const hex = `#${pixel.slice(0, 6)}`
    counts.set(hex, (counts.get(hex) ?? 0) + 1)
  }
  // Six digits in one case stand in the order of the numbers they write.
  return Array.from(counts, ([hex, pixels]) => ({ hex, pixels })).sort(
    (one, other) => other.pixels - one.pixels || (one.hex < other.hex ? -1 : 1),
  )
}

/** Where the one image of `gif-part.gif` starts, after its header and its palette of four colors. */
const GIF_PART_IMAGE_AT = 13 + 4 * 3

/** The last byte of a GIF. */
const GIF_TRAILER = 0x3b

/** The two bytes that start the frame header of a baseline JPEG. */
const BASELINE_FRAME = [0xff, 0xc0]

/** The second byte of the start of a frame header of the lossless process. */
const LOSSLESS_PROCESS = 0xc3

/** The programs a result names once both fakes ran. */
const BOTH: ImageReadOutput["programs"] = [
  { name: "ffprobe", version: "9.1" },
  { name: "ffmpeg", version: "9.1" },
]

/** The box of a kept picture whose pixels show to all four edges. */
const WHOLE = {
  x: 0,
  y: 0,
  width: 21,
  height: 13,
  margins: { left: 0, top: 0, right: 0, bottom: 0 },
  offset: { x: 0, y: 0 },
}

describe("what the image read measures of a decoded frame", () => {
  test("is every count of a JPEG, with how its frame was made", async () => {
    const result = await measure("jpeg-420.jpg")
    const colors = colorsOf(expectedFrame("jpeg-420.jpg"))
    expect(colors.length).toBeGreaterThan(DEFAULT_LIMIT)
    expect(result).toEqual({
      report_version: 1,
      method: "measure",
      path: join(place.cwd, "jpeg-420.jpg"),
      kind: "jpeg",
      size_bytes: framePicture("jpeg-420.jpg").length,
      width: 21,
      height: 13,
      pixels: {
        count: 273,
        decoded_by: "ffmpeg",
        frame: "first",
        layout: "yuvj420p",
        color: { across: 2, down: 2, range: "full", matrix: "bt601" },
        lossy: true,
      },
      alpha: { transparent: 0, partial: 0, opaque: 273, mean: 255, box: WHOLE },
      colors: { distinct: colors.length, list: colors.slice(0, DEFAULT_LIMIT) },
      reported: [],
      programs: BOTH,
      failed: [],
      not_run: [],
      cut: { "colors.list": colors.length - DEFAULT_LIMIT },
      note: DECODER_NOTE,
    })
  })

  test("is of a JPEG as it is stored, whatever turn it asks for", async () => {
    const result = await measure("jpeg-turned.jpg")
    expect([result.width, result.height]).toEqual([21, 13])
  })

  test.each<[name: string, lossy: boolean, transparent: number, partial: number, opaque: number, mean: number]>([
    ["webp-lossless-alpha.webp", false, 1, 271, 1, 127.586],
    ["gif-clear.gif", false, 17, 0, 256, 239.121],
    ["webp-lossy-alpha.webp", true, 1, 271, 1, 127.586],
  ])(
    "counts the alpha of %s, and says whether it is lossy",
    async (name, lossy, transparent, partial, opaque, mean) => {
      const result = await measure(name)
      expect(result.pixels?.lossy).toBe(lossy)
      expect(result.alpha).toEqual({ transparent, partial, opaque, mean, box: WHOLE })
    },
  )
})

describe("a GIF whose first image is not the whole of its screen", () => {
  /** Where the image of both kept pictures lies on their screen of 21 by 13 pixels. */
  const FIRST_IMAGE = { x: 3, y: 2, width: 10, height: 6 }

  test("is measured as its whole screen, with where the image lies", async () => {
    const result = await measure("gif-part.gif")
    expect(result.pixels).toEqual({
      count: 273,
      decoded_by: "ffmpeg",
      frame: "first",
      first_image: FIRST_IMAGE,
      layout: "bgra",
      lossy: false,
    })
    // The decoder put the screen's background color around the image, so every pixel of the screen shows.
    expect(result.alpha).toEqual({ transparent: 0, partial: 0, opaque: 273, mean: 255, box: WHOLE })
  })

  test("has its box at the image where the decoder puts nothing around it", async () => {
    const result = await measure("gif-part-clear.gif")
    expect(result.pixels?.first_image).toEqual(FIRST_IMAGE)
    // Of the 60 pixels of the image, 15 name the color that stands for none.
    expect(result.alpha).toEqual({
      transparent: 228,
      partial: 0,
      opaque: 45,
      mean: 42.033,
      box: { ...FIRST_IMAGE, margins: { left: 3, top: 2, right: 8, bottom: 5 }, offset: { x: -2.5, y: -1.5 } },
    })
  })

  test("says how many images the file holds, where it holds more than the one that was measured", async () => {
    // The kept picture with its one image written twice: what stands before the image, the image, and the image.
    const one = framePicture("gif-part.gif")
    const image = one.subarray(GIF_PART_IMAGE_AT, -1)
    const bytes = Uint8Array.from([...one.subarray(0, -1), ...image, GIF_TRAILER])
    expect((await measure("gif-part.gif", { bytes })).pixels).toMatchObject({ frame: "first", frames: 2 })
    expect((await measure("gif-part.gif")).pixels).not.toHaveProperty("frames")
  })

  test("says nothing of a first image that is the whole screen", async () => {
    expect((await measure("gif.gif")).pixels).toEqual({
      count: 273,
      decoded_by: "ffmpeg",
      frame: "first",
      layout: "bgra",
      lossy: false,
    })
  })
})

describe("whether a decoded frame is lossy", () => {
  /** How the frame of the gray JPEG was read, whatever its file says of its coding. */
  const gray = { count: 273, decoded_by: "ffmpeg", frame: "first", layout: "gray" } as const

  test("is what the file's own header says of its coding, whatever layout the decoder gives", async () => {
    // A gray JPEG comes in a layout with no color to convert, and its coding loses information all the same.
    expect((await measure("jpeg-gray.jpg")).pixels).toEqual({ ...gray, lossy: true })
  })

  test("is false of a JPEG whose frame header names the lossless process", async () => {
    // The fakes print what was kept of the picture, whatever the file holds: only its header is another.
    const bytes = framePicture("jpeg-gray.jpg")
    bytes[Buffer.from(bytes).indexOf(Buffer.from(BASELINE_FRAME)) + 1] = LOSSLESS_PROCESS
    expect((await measure("jpeg-gray.jpg", { bytes })).pixels).toEqual({ ...gray, lossy: false })
  })
})

describe("a frame whose pixels were not read", () => {
  test.each<[program: "ffprobe" | "ffmpeg", how: FakeFrame, ran: ImageReadOutput["programs"]]>([
    ["ffmpeg", { decode: false }, BOTH.slice(0, 1)],
    ["ffprobe", { probe: false }, []],
  ])("still gives the picture's size where %s is missing", async (program, how, ran) => {
    const result = await measure("jpeg-420.jpg", how)
    expect(result).toEqual({
      report_version: 1,
      method: "measure",
      path: join(place.cwd, "jpeg-420.jpg"),
      kind: "jpeg",
      size_bytes: framePicture("jpeg-420.jpg").length,
      width: 21,
      height: 13,
      reported: [],
      programs: ran,
      failed: [],
      not_run: [
        {
          what: "pixels",
          reason: "program_missing",
          program,
          detail: `${program} is in no directory of PATH that is searched. A person installs it, or names it with the ${program}_path setting.`,
        },
      ],
      note: NO_PIXELS_NOTE,
    })
  })

  test("is listed as failed where ffprobe names no picture, with what it said", async () => {
    const json = printing(recordingPath("animated.webp", NEWEST))
    const err = printing(recordingPath("animated.webp", NEWEST, "err"))
    const probe = `${json}; ${err} >&2`
    fakeFrame(place.bin, "animated.webp", { probe, decode: "exit 1" })
    const path = putBytes(place, "animated.webp", fixture("animated.webp"))
    const result = await read(place, { path })
    expect([result.width, result.height, result.pixels, result.alpha]).toEqual([20, 12, undefined, undefined])
    expect(result.failed).toEqual([
      {
        what: "pixels",
        reason: "no_frame",
        program: "ffprobe",
        detail: "ffprobe names no picture in the file: no stream of it has a size and a layout.",
      },
    ])
    expect(result.reported).toEqual(["[webp @ 0x*] image data not found"])
    expect([result.not_run, result.note]).toEqual([[], NO_PIXELS_NOTE])
  })

  test("holds what a program said to the limit, and counts what is left out", async () => {
    const decode = "echo one >&2; echo two >&2; echo three >&2; exit 1"
    const result = await measure("jpeg-420.jpg", { decode }, { limit: 1 })
    expect(result.reported).toEqual(["one"])
    expect(result.cut).toEqual({ reported: 2 })
  })
})
