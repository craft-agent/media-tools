import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test"
import { Buffer } from "node:buffer"
import { readFileSync } from "node:fs"
import { performance } from "node:perf_hooks"
import * as encode from "../../pixels/encode"
import { framePath, framePicture, printing } from "../../pixels/pixels.testing"
import { create, encodes, fakeWriting, folders, makeCreatePlace, putDecoded, type CreatePlace } from "./create.testing"
import { createImage } from "./make"

/** The place a test runs in, with its fakes of the programs. */
let place: CreatePlace

beforeEach(() => {
  place = makeCreatePlace()
})

afterEach(() => {
  mock.restore()
  place.remove()
})

/** The kept picture ffmpeg writes at a quality of at least 50, of 558 bytes, and the one under it, of 418. */
const FINE = "webp-lossy-alpha.webp"
const COARSE = "webp-lossy.webp"

/** A line of shell that writes one kept picture for a quality of at least 50, and another under it. */
const byQuality = (atLeast: string, under: string) =>
  `while [ $# -gt 0 ]; do if [ "$1" = "-quality" ]; then q=$2; fi; shift; done; if [ "$q" -ge 50 ]; then ${printing(framePath(atLeast))}; else ${printing(framePath(under))}; fi`

/** The call that searches qualities from 40 to 60 under a cap. */
const ranged = (path: string, max_size_bytes: number) => ({
  path,
  format: "webp",
  quality_min: 40,
  quality_max: 60,
  max_size_bytes,
})

/** A quality that was tried, with the bytes of the picture ffmpeg writes at it. */
const triedAt = (quality: number) => ({ quality, size_bytes: quality >= 50 ? 558 : 418 })

/** Puts the fakes into the place that write by the quality and decode the picture that is taken, and the source. */
function put(taken: string): string {
  fakeWriting(place, taken, { encode: byQuality(FINE, COARSE) })
  return putDecoded(place, COARSE)
}

describe("a range of quality under a cap", () => {
  test("writes the finest found to meet it, with every value tried in the order tried", async () => {
    const result = await create(place, ranged(put(COARSE), 500))
    const [file] = result.files
    const tried = [60, 40, 50, 45, 47, 48, 49].map(triedAt)
    expect(Buffer.compare(readFileSync(file!.path), framePicture(COARSE))).toBe(0)
    expect(file!.encoding).toEqual({ quality: 49, tried })
    expect(result.thresholds).toEqual([{ name: "max_size_bytes", given: 500, measured: 418, met: true }])
    expect(encodes(place).map((run) => Number(/-quality (\d+)/.exec(run)![1]))).toEqual([60, 40, 50, 45, 47, 48, 49])
    const record = JSON.parse(readFileSync(result.record, "utf8"))
    expect(record.arguments).toMatchObject({ format: "webp", quality_min: 40, quality_max: 60, max_size_bytes: 500 })
    expect(record.arguments).not.toHaveProperty("quality")
    expect(record.measures["image.webp"].encoding).toEqual({ quality: 49, tried })
  })

  test("writes the coarsest where neither end meets it and its file is the smaller, the cap not met", async () => {
    const result = await create(place, ranged(put(COARSE), 400))
    expect(result.files[0]!.encoding).toEqual({ quality: 40, tried: [triedAt(60), triedAt(40)] })
    expect(result.thresholds).toEqual([{ name: "max_size_bytes", given: 400, measured: 418, met: false }])
  })

  test("writes the finest where neither end meets it and its file is the smaller, the cap not met", async () => {
    fakeWriting(place, COARSE, { encode: byQuality(COARSE, FINE) })
    const result = await create(place, ranged(putDecoded(place, COARSE), 400))
    const [file] = result.files
    const tried = [
      { quality: 60, size_bytes: 418 },
      { quality: 40, size_bytes: 558 },
    ]
    expect(Buffer.compare(readFileSync(file!.path), framePicture(COARSE))).toBe(0)
    expect(file!.encoding).toEqual({ quality: 60, tried })
    expect(result.thresholds).toEqual([{ name: "max_size_bytes", given: 400, measured: 418, met: false }])
  })

  test("tries the finest alone where it meets it", async () => {
    const result = await create(place, ranged(put(FINE), 600))
    expect(result.files[0]!.encoding).toEqual({ quality: 60, tried: [triedAt(60)] })
    expect(result.thresholds).toEqual([{ name: "max_size_bytes", given: 600, measured: 558, met: true }])
  })

  test("runs nothing further where the call's time passed after a run", async () => {
    const path = put(COARSE)
    const real = encode.encodePicture
    const now = performance.now.bind(performance)
    let skipped = 0
    spyOn(performance, "now").mockImplementation(() => now() + skipped)
    const spied = spyOn(encode, "encodePicture").mockImplementation(async (...args) => {
      const bytes = await real(...args)
      skipped = 3_600_000
      return bytes
    })
    const error = await createImage(
      { path, format: "webp", quality_min: 40, quality_max: 60, max_size_bytes: 500 },
      place.ctx(),
    ).catch((thrown: unknown) => thrown)
    expect(error).toMatchObject({ code: "upstream_error", details: { reason: "time_limit", timeout_seconds: 300 } })
    expect(spied).toHaveBeenCalledTimes(1)
    expect(folders(place)).toEqual([])
  })
})

describe("a range of quantizer under a cap", () => {
  test("starts at the least, which is the finest, then tries the largest, the coarsest", async () => {
    const kept = "jpeg-420.jpg"
    const byQuantizer = `while [ $# -gt 0 ]; do if [ "$1" = "-q:v" ]; then q=$2; fi; shift; done; if [ "$q" -le 10 ]; then ${printing(framePath("jpeg-444.jpg"))}; else ${printing(framePath(kept))}; fi`
    fakeWriting(place, kept, { encode: byQuantizer })
    const path = putDecoded(place, kept)
    const args = { path, format: "jpeg", quantizer_min: 8, quantizer_max: 14, chroma: "half", max_size_bytes: 1_100 }
    const result = await create(place, args)
    const at = (quantizer: number) => ({ quantizer, size_bytes: quantizer <= 10 ? 1288 : 1002 })
    expect(result.files[0]!.encoding).toEqual({ quantizer: 11, chroma: "half", tried: [8, 14, 11, 10].map(at) })
    expect(result.thresholds).toEqual([{ name: "max_size_bytes", given: 1_100, measured: 1002, met: true }])
  })
})
