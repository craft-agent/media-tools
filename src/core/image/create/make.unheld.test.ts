import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { putBytes } from "../../file/file.testing"
import { expectedFrame, pngOf } from "../../pixels/pixels.testing"
import { runsOf } from "../../programs/programs.testing"
import {
  FRAME_SIZE,
  create,
  fakeWriting,
  folders,
  makeCreatePlace,
  putDecoded,
  refusal,
  type CreatePlace,
} from "./create.testing"

/** The place a test runs in, with its fakes of the programs. */
let place: CreatePlace

beforeEach(() => {
  place = makeCreatePlace()
})

afterEach(() => place.remove())

/** The runs of either program on a file: what was asked of a build is none. */
const onFiles = () =>
  [...runsOf(place.bin, "ffprobe"), ...runsOf(place.bin, "ffmpeg")].filter((run) => run.includes("/dev/fd/"))

/** A PNG of a kept picture's pixels of which two are not opaque: one partly and one fully transparent. */
function putSeeThrough(): string {
  const data = Uint8Array.from(expectedFrame("jpeg-444.jpg"))
  data[3] = 254
  data[7] = 0
  return putBytes(place, "through.png", pngOf({ ...FRAME_SIZE, data }))
}

/** The operation that pads a picture onto a transparent canvas of this size. */
const padded = (width: number, height: number) => ({
  op: "fit",
  mode: "pad",
  width,
  height,
  place: "top_left",
  fill: "transparent",
})

describe("what a format cannot hold is refused", () => {
  test("is for a JPEG a pixel that is not opaque, with the operation that flattens named", async () => {
    fakeWriting(place, "jpeg-444.jpg")
    const path = putSeeThrough()
    expect(await refusal(place, { path, format: "jpeg", quantizer: 5, chroma: "full" })).toMatchObject({
      code: "invalid_argument",
      message:
        "A JPEG holds no alpha, and 2 of the picture's pixels are not opaque. `flatten` lays every pixel over a color.",
      details: { not_opaque: 2 },
    })
    expect(onFiles()).toEqual([])
    expect(folders(place)).toEqual([])
  })

  test("is nothing of the same picture once it is flattened", async () => {
    fakeWriting(place, "jpeg-444.jpg")
    const path = putSeeThrough()
    const operations = [{ op: "flatten", color: "#000000" }]
    const result = await create(place, { path, format: "jpeg", quantizer: 5, chroma: "full", operations })
    expect(result.files[0]!.kind).toBe("jpeg")
  })

  test.each<[width: number, height: number]>([
    [16_384, 13],
    [21, 16_384],
  ])("is for a WebP a side over 16,383 pixels (%d by %d)", async (width, height) => {
    fakeWriting(place, "webp-lossless.webp")
    const path = putDecoded(place, "webp-lossless.webp")
    const operations = [padded(width, height)]
    expect(await refusal(place, { path, format: "webp", lossless: true, operations })).toMatchObject({
      code: "invalid_argument",
      message: `A WebP has at most 16,383 pixels on a side, and the picture is ${width} by ${height} pixels.`,
      details: { limit_side: 16_383, width, height },
    })
    expect(onFiles()).toEqual([])
    expect(folders(place)).toEqual([])
  })
})
