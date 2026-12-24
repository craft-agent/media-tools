import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { framePath, framePlanesPath, frameProbePath, printing } from "../../pixels/pixels.testing"
import { DEFAULT_LIMIT } from "../../result"
import { create, fakeWriting, makeCreatePlace, putDecoded, putSource, type CreatePlace } from "./create.testing"

/** The place a test runs in, with its fakes of the programs. */
let place: CreatePlace

beforeEach(() => {
  place = makeCreatePlace()
})

afterEach(() => place.remove())

/** The kept picture ffmpeg writes, and the call for it. */
const KEPT = "webp-lossy.webp"
const WEBP = { format: "webp", quality: 80 } as const

/** A line of shell that says something on the error output, then writes a kept file. */
const saying = (said: string, path: string) => `echo "${said}" >&2; ${printing(path)}`

/** A line of shell that says as many numbered lines as asked, then writes a kept file. */
const sayingMany = (count: number, said: string, path: string) =>
  `i=0; while [ $i -lt ${count} ]; do echo "${said} $i" >&2; i=$((i + 1)); done; ${printing(path)}`

describe("what the programs said of a file ffmpeg wrote", () => {
  test("is what was said as it was written, then as it was read back, ffprobe before ffmpeg", async () => {
    fakeWriting(place, KEPT, {
      encode: saying("as encoded", framePath(KEPT)),
      probe: saying("as probed", frameProbePath(KEPT)),
      decode: saying("as decoded", framePlanesPath(KEPT)),
    })
    const result = await create(place, { path: putDecoded(place, KEPT), ...WEBP })
    expect(result.files[0]!.reported).toEqual(["as encoded", "as probed", "as decoded"])
    expect(result.source.reported).toEqual([])
    const record = readFileSync(result.record, "utf8")
    expect(JSON.parse(record).measures["image.webp"]).not.toHaveProperty("reported")
    expect(record).not.toMatch(/as (encoded|probed|decoded)/)
  })

  test("is an empty list where nothing was said", async () => {
    fakeWriting(place, KEPT)
    const result = await create(place, { path: putDecoded(place, KEPT), ...WEBP })
    expect(result.files[0]!.reported).toEqual([])
    expect(result).not.toHaveProperty("cut")
  })

  test("is nothing of a PNG's file", async () => {
    const result = await create(place, { path: putSource(place, "tones") })
    expect(result.files[0]).not.toHaveProperty("reported")
  })

  test("is, for a range, what was said by the run of the value taken alone", async () => {
    const byQuality = `while [ $# -gt 0 ]; do if [ "$1" = "-quality" ]; then q=$2; fi; shift; done; echo "at $q" >&2; if [ "$q" -ge 50 ]; then ${printing(framePath("webp-lossy-alpha.webp"))}; else ${printing(framePath(KEPT))}; fi`
    fakeWriting(place, KEPT, { encode: byQuality })
    const args = { format: "webp", quality_min: 40, quality_max: 60, max_size_bytes: 500 }
    const result = await create(place, { path: putDecoded(place, KEPT), ...args })
    expect(result.files[0]!.encoding).toMatchObject({ quality: 49 })
    expect(result.files[0]!.reported).toEqual(["at 49"])
  })

  test("is held to the limit of a list, with what is left out counted", async () => {
    fakeWriting(place, KEPT, {
      encode: sayingMany(40, "wrote", framePath(KEPT)),
      decode: sayingMany(20, "read", framePlanesPath(KEPT)),
    })
    const result = await create(place, { path: putDecoded(place, KEPT), ...WEBP })
    const { reported } = result.files[0]!
    expect(reported).toHaveLength(DEFAULT_LIMIT)
    expect([reported![0], reported![39], reported![40], reported![49]]).toEqual([
      "wrote 0",
      "wrote 39",
      "read 0",
      "read 9",
    ])
    expect(result.cut).toEqual({ "files.reported": 10 })
  })
})
