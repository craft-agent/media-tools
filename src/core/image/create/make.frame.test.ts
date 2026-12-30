import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { expectedFrame, framePlanesPath, printing } from "../../pixels/pixels.testing"
import { RGBA_BYTES, type Rgba } from "../../pixels/rgba"
import { DEFAULT_LIMIT } from "../../result"
import { create, makeCreatePlace, pictureAt, putFrame, type CreatePlace } from "./create.testing"
import { CREATED_FROM_DECODER_NOTE, type ImageCreateOutput } from "./schemas"

/** The place a test runs in, with its fakes of the programs. */
let place: CreatePlace

beforeEach(() => {
  place = makeCreatePlace()
})

afterEach(() => place.remove())

/** The programs a result names once both fakes ran. */
const BOTH: ImageCreateOutput["programs"] = [
  { name: "ffprobe", version: "9.1" },
  { name: "ffmpeg", version: "9.1" },
]

/** A picture turned a quarter clockwise: its pixel at `(x, y)` is the stored one at `(y, height - 1 - x)`. */
function quarterTurned({ width, height, data }: Rgba): Rgba {
  const made = new Uint8Array(data.length)
  for (let y = 0; y < width; y++) {
    for (let x = 0; x < height; x++) {
      const from = ((height - 1 - x) * width + y) * RGBA_BYTES
      made.set(data.subarray(from, from + RGBA_BYTES), (y * height + x) * RGBA_BYTES)
    }
  }
  return { width: height, height: width, data: made }
}

describe("a picture a decoder reads", () => {
  test.each(["jpeg-420.jpg", "gif.gif", "webp-lossless-alpha.webp"])(
    "is written from the frame of %s, and says what decoded it",
    async (name) => {
      const path = putFrame(place, name)
      const result = await create(place, { path })
      expect(result.source.pixels).toMatchObject({ decoded_by: "ffmpeg", frame: "first" })
      expect(result.programs).toEqual(BOTH)
      expect(result.note).toBe(CREATED_FROM_DECODER_NOTE)
      expect(result.files[0]!.pixels).toEqual({ count: 273, decoded_by: "package", frame: "still" })
      expect((await pictureAt(result.files[0]!.path)).data).toEqual(expectedFrame(name))
    },
  )

  test("is written as stored where the call lists no `turn`, with the orientation the file gives", async () => {
    const path = putFrame(place, "jpeg-turned.jpg")
    const result = await create(place, { path })
    expect(result.source.orientation).toEqual({ mirror: false, turn: 90 })
    expect(result.written_as).toBe("stored")
    expect(await pictureAt(result.files[0]!.path)).toEqual({
      width: 21,
      height: 13,
      data: expectedFrame("jpeg-turned.jpg"),
    })
  })

  test("is written as shown where the call lists `turn`", async () => {
    const path = putFrame(place, "jpeg-turned.jpg")
    const result = await create(place, { path, operations: [{ op: "turn" }] })
    expect(result.source.orientation).toEqual({ mirror: false, turn: 90 })
    expect(result.written_as).toBe("shown")
    expect(result.operations).toEqual([{ op: "turn", mirror: false, turn: 90, width: 13, height: 21 }])
    const stored = { width: 21, height: 13, data: expectedFrame("jpeg-turned.jpg") }
    expect(await pictureAt(result.files[0]!.path)).toEqual(quarterTurned(stored))
  })

  test("names both programs with their versions in the record", async () => {
    const path = putFrame(place, "jpeg-420.jpg")
    const result = await create(place, { path })
    expect(JSON.parse(readFileSync(result.record, "utf8")).programs).toEqual(BOTH)
  })

  test("holds what a program said to the limit, and counts what is left out", async () => {
    const said = 'i=0; while [ $i -lt 60 ]; do echo "line $i" >&2; i=$((i + 1)); done'
    const path = putFrame(place, "gif.gif", { decode: `${said}; ${printing(framePlanesPath("gif.gif"))}` })
    const result = await create(place, { path })
    expect(result.source.reported).toHaveLength(DEFAULT_LIMIT)
    expect(result.cut).toEqual({ "source.reported": 60 - DEFAULT_LIMIT })
  })
})
