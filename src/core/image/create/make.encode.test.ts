import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { Buffer } from "node:buffer"
import { readFileSync } from "node:fs"
import { basename } from "node:path"
import { putBytes } from "../../file/file.testing"
import { expectedFrame, framePicture, pngOf } from "../../pixels/pixels.testing"
import { RGBA_BYTES } from "../../pixels/rgba"
import { recordRead } from "../../record/read"
import { invoke } from "../../tool"
import {
  FRAME_SIZE,
  create,
  encodes,
  fakeWriting,
  folders,
  makeCreatePlace,
  putDecoded,
  refusal,
  type CreatePlace,
} from "./create.testing"
import { ENCODED_NOTE, type ImageCreateOutput } from "./schemas"

/** The place a test runs in, with its fakes of the programs. */
let place: CreatePlace

beforeEach(() => {
  place = makeCreatePlace()
})

afterEach(() => place.remove())

/** The programs a result names of a file ffmpeg wrote. */
const BOTH: ImageCreateOutput["programs"] = [
  { name: "ffprobe", version: "9.1" },
  { name: "ffmpeg", version: "9.1" },
]

/** The alpha of a kept picture whose every pixel is opaque. */
const OPAQUE_ALPHA = {
  transparent: 0,
  partial: 0,
  opaque: 273,
  mean: 255,
  box: { x: 0, y: 0, width: 21, height: 13 },
}

/** The alpha of the two kept pictures that hold transparency. */
const PARTIAL_ALPHA = { transparent: 1, partial: 271, opaque: 1, mean: 127.586 }

/** Whether the file a result names holds the bytes of a kept picture. */
const holdsKept = (result: ImageCreateOutput, name: string) =>
  Buffer.compare(readFileSync(result.files[0]!.path), framePicture(name)) === 0

/** What the record of a result holds, its arguments without the source. */
function recorded(result: ImageCreateOutput) {
  const record = JSON.parse(readFileSync(result.record, "utf8"))
  const { path: _, ...args } = record.arguments
  return { args, measures: record.measures, programs: record.programs }
}

/** A PNG of the pixels of a kept picture with every fully transparent pixel given another color. */
function recolored(name: string): Uint8Array {
  const data = Uint8Array.from(expectedFrame(name))
  for (let at = 0; at < data.length; at += RGBA_BYTES) {
    if (data[at + 3] === 0) data.set([1, 2, 3], at)
  }
  expect(Buffer.compare(data, expectedFrame(name))).not.toBe(0)
  return pngOf({ ...FRAME_SIZE, data })
}

describe("a WebP written without loss", () => {
  test("is the file ffmpeg wrote, with what was measured of it read back", async () => {
    fakeWriting(place, "webp-lossless.webp")
    const path = putDecoded(place, "webp-lossless.webp")
    const result = await create(place, { path, format: "webp", lossless: true })
    const [file] = result.files
    expect(holdsKept(result, "webp-lossless.webp")).toBe(true)
    expect(basename(file!.path)).toBe("image.webp")
    expect(file).toMatchObject({ name: "image.webp", kind: "webp", width: 21, height: 13, size_bytes: 412 })
    expect(file).not.toHaveProperty("stored")
    expect(file!.pixels).toMatchObject({ count: 273, decoded_by: "ffmpeg", frame: "first", lossy: false })
    expect(file!.alpha).toMatchObject(OPAQUE_ALPHA)
    expect(file!.encoding).toEqual({ lossless: true })
    expect(result.programs).toEqual(BOTH)
    expect(result.note).toBe(ENCODED_NOTE)
    expect(encodes(place)).toHaveLength(1)
  })

  test("has a record of the encoding as executed, which verifies", async () => {
    fakeWriting(place, "webp-lossless.webp")
    const path = putDecoded(place, "webp-lossless.webp")
    const result = await create(place, { path, format: "webp", lossless: true, name: "still" })
    const { args, measures, programs } = recorded(result)
    expect(args).toStrictEqual({ operations: [], format: "webp", lossless: true, name: "still" })
    expect(measures["still.webp"]).toMatchObject({ kind: "webp", encoding: { lossless: true } })
    expect(programs).toEqual(BOTH)
    const verified = await invoke(recordRead, { method: "verify", path: result.folder }, place.ctx())
    expect(verified).toMatchObject({ record: { state: "well_formed" }, match_count: 1 })
  })

  test("is kept where only the color of a fully transparent pixel is another one", async () => {
    fakeWriting(place, "webp-lossless-alpha.webp")
    const path = putBytes(place, "other.png", recolored("webp-lossless-alpha.webp"))
    const result = await create(place, { path, format: "webp", lossless: true })
    expect(holdsKept(result, "webp-lossless-alpha.webp")).toBe(true)
    expect(result.files[0]!.alpha).toMatchObject(PARTIAL_ALPHA)
  })

  test.each<[said: string, source: string, written: string]>([
    ["the color of a pixel that shows", "webp-lossy.webp", "webp-lossless.webp"],
    ["the alpha", "webp-lossless.webp", "webp-lossless-alpha.webp"],
  ])("is not kept where it reads back with another %s", async (_, source, written) => {
    fakeWriting(place, written)
    const path = putDecoded(place, source)
    expect(await refusal(place, { path, format: "webp", lossless: true })).toMatchObject({
      code: "upstream_error",
      message: "The WebP that ffmpeg wrote without loss reads back as other pixels, so nothing was kept.",
      details: { reason: "unreadable_output", program: "ffmpeg" },
    })
    expect(folders(place)).toEqual([])
  })
})

describe("a WebP written at a quality", () => {
  test.each<[name: string, alpha: object]>([
    ["webp-lossy.webp", OPAQUE_ALPHA],
    ["webp-lossy-alpha.webp", PARTIAL_ALPHA],
  ])("says the quality and that its coding loses, with the alpha read back (%s)", async (name, alpha) => {
    fakeWriting(place, name)
    const path = putDecoded(place, "webp-lossless.webp")
    const result = await create(place, { path, format: "webp", quality: 80 })
    expect(holdsKept(result, name)).toBe(true)
    expect(result.files[0]!.encoding).toEqual({ quality: 80 })
    expect(result.files[0]!.pixels).toMatchObject({ decoded_by: "ffmpeg", lossy: true })
    expect(result.files[0]!.alpha).toMatchObject(alpha)
    expect(encodes(place)[0]).toContain("-lossless 0 -quality 80 ")
  })

  test("counts what is left of a removed color on the pixels read back", async () => {
    fakeWriting(place, "webp-lossy.webp")
    const path = putDecoded(place, "webp-lossy.webp")
    const operations = [{ op: "remove", color: "#000000", tolerance: 255, by: "key" }]
    const result = await create(place, { path, format: "webp", quality: 80, operations })
    expect(result.files[0]!.key_colors).toMatchObject([{ hex: "#000000", tolerance: 255, opaque: 273, partial: 0 }])
  })
})

describe("a JPEG", () => {
  test.each<[name: string, chroma: "full" | "half", layout: string, size: number]>([
    ["jpeg-444.jpg", "full", "yuvj444p", 1288],
    ["jpeg-420.jpg", "half", "yuvj420p", 1002],
  ])("is written at its quantizer with its color as said (%s)", async (name, chroma, layout, size) => {
    fakeWriting(place, name)
    const path = putDecoded(place, name)
    const result = await create(place, { path, format: "jpeg", quantizer: 5, chroma })
    const [file] = result.files
    expect(holdsKept(result, name)).toBe(true)
    expect(file).toMatchObject({ name: "image.jpg", kind: "jpeg", size_bytes: size })
    expect(file).not.toHaveProperty("stored")
    expect(file!.pixels).toMatchObject({ decoded_by: "ffmpeg", layout, lossy: true })
    expect(file!.alpha).toMatchObject(OPAQUE_ALPHA)
    expect(file!.encoding).toEqual({ quantizer: 5, chroma })
    expect(result.note).toBe(ENCODED_NOTE)
    expect(encodes(place)[0]).toContain(`-c:v mjpeg -pix_fmt ${layout} -q:v 5 `)
    expect(recorded(result).args).toStrictEqual({
      operations: [],
      format: "jpeg",
      quantizer: 5,
      chroma,
      name: "image",
    })
  })
})
