import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { sourceOfBytes } from "../../file/source"
import { sha256 } from "../../output/output.testing"
import { hexPixels } from "../../pixels/pixels.testing"
import { readPngPixels } from "../../pixels/png"
import type { WrittenColor } from "../../pixels/png/layout"
import { recordRead } from "../../record/read"
import { invoke } from "../../tool"
import { measureAlpha } from "../alpha"
import { CASES, expectedPicture, sourcePicture } from "../edit/edit.testing"
import { create, folders, makeCreatePlace, pictureAt, putSource, type CreatePlace } from "./create.testing"
import { CREATED_NOTE, MAX_OPERATIONS, type ImageCreateOutput } from "./schemas"

/** The place a test runs in, with no program on its `PATH`. */
let place: CreatePlace

beforeEach(() => {
  place = makeCreatePlace()
})

afterEach(() => place.remove())

/** A fit of the fixtures of the operations, by the name its pixels are kept under, as a call lists it. */
function fitCase(name: string) {
  const kept = CASES.fit.find(({ expected }) => expected === name)!
  const { source, canvas, place: where, mapping, mode } = kept
  const fill = "fill" in kept ? { fill: kept.fill } : {}
  const rule = "rule" in kept ? { rule: kept.rule } : {}
  return { kept, source, mapping, operation: { op: "fit", mode, ...canvas, place: where, ...fill, ...rule } }
}

/** How a PNG file the package wrote stores a pixel. */
async function storedAt(path: string): Promise<ImageCreateOutput["files"][number]["stored"]> {
  const { stored } = await readPngPixels(sourceOfBytes(new Uint8Array(readFileSync(path))))
  return { color: stored.color as WrittenColor, bits: stored.bits }
}

describe("a PNG written from a PNG", () => {
  test.each(["fit-tones-contain-16x16-middle", "fit-tones-cover-5x5-top_left"])(
    "holds the pixels of %s, and says what was filled and cut",
    async (name) => {
      const { kept, source, mapping, operation } = fitCase(name)
      const path = putSource(place, source)
      const result = await create(place, { path, operations: [operation] })
      expect(await pictureAt(result.files[0]!.path)).toEqual(expectedPicture(kept))
      expect(result.operations).toMatchObject([
        { op: "fit", filled: mapping.filled, outside: mapping.cut, x: mapping.x, y: mapping.y, scaled: mapping.scaled },
      ])
      expect(result.files[0]).toMatchObject({ width: kept.width, height: kept.height })
    },
  )

  test("holds the source's pixels with no operation, the color of a transparent one too", async () => {
    const path = putSource(place, "cutout")
    const result = await create(place, { path })
    const source = await sourcePicture("cutout")
    const hidden = hexPixels(source.data).filter((pixel) => pixel.endsWith("00") && !pixel.startsWith("000000"))
    expect(hidden.length).toBeGreaterThan(0)
    expect((await pictureAt(result.files[0]!.path)).data).toEqual(source.data)
    expect(result.operations).toEqual([])
  })

  test("is told in a result by every key, with the file measured from the file", async () => {
    const { kept, operation } = fitCase("fit-tones-contain-16x16-middle")
    const path = putSource(place, "tones")
    const result = await create(place, { path: "tones.png", operations: [operation] })
    const file = result.files[0]!
    const bytes = new Uint8Array(readFileSync(file.path))
    expect(result).toEqual({
      report_version: 1,
      source: {
        path,
        kind: "png",
        size_bytes: statSync(path).size,
        width: 9,
        height: 7,
        pixels: { count: 63, decoded_by: "package", frame: "still" },
        reported: [],
      },
      operations: expect.any(Array),
      written_as: "stored",
      folder: join(place.out, "image", folders(place)[0]!),
      record: join(result.folder, "record.json"),
      record_sha256: sha256(readFileSync(result.record)),
      files: [
        {
          name: "image.png",
          path: join(result.folder, "image.png"),
          size_bytes: bytes.length,
          sha256: sha256(bytes),
          kind: "png",
          width: 16,
          height: 16,
          stored: await storedAt(file.path),
          pixels: { count: 256, decoded_by: "package", frame: "still" },
          alpha: measureAlpha(expectedPicture(kept)),
        },
      ],
      programs: [],
      failed: [],
      not_run: [],
      note: CREATED_NOTE,
    })
  })

  test("takes the name the call gives", async () => {
    const path = putSource(place, "tones")
    const result = await create(place, { path, name: "hero_2" })
    expect(result.files[0]!.name).toBe("hero_2.png")
  })

  test("is written as it is where the call lists `turn`, since no orientation is read of a PNG", async () => {
    const path = putSource(place, "tones")
    const result = await create(place, { path, operations: [{ op: "turn" }] })
    expect(result.written_as).toBe("stored")
    expect(result.operations).toEqual([{ op: "turn", mirror: false, turn: 0, width: 9, height: 7 }])
    expect((await pictureAt(result.files[0]!.path)).data).toEqual((await sourcePicture("tones")).data)
  })

  test("runs as many operations as a call can list, each on what the one before it left", async () => {
    const path = putSource(place, "tones")
    const operations = Array.from({ length: MAX_OPERATIONS }, (_, at) => {
      return { op: "fit", mode: "pad", width: 10 + at, height: 7, place: "left", fill: "transparent" }
    })
    const result = await create(place, { path, operations })
    expect(result.operations.map(({ width }) => width)).toEqual(operations.map(({ width }) => width))
    // Each canvas is one pixel wider than the picture it is given, which is the canvas before it.
    expect(result.operations.map(({ filled }) => filled?.right)).toEqual(operations.map(() => 1))
    expect(result.files[0]).toMatchObject({ width: 9 + MAX_OPERATIONS, height: 7 })
  })
})

describe("the record of a call", () => {
  test("states the arguments as executed, the source and what was measured, and verifies", async () => {
    const path = putSource(place, "cutout")
    const result = await create(place, {
      path,
      operations: [{ op: "trim" }, { op: "flatten", color: "#AABBCC" }],
      max_size_bytes: 10_000,
    })
    const record = JSON.parse(readFileSync(result.record, "utf8"))
    const file = result.files[0]!
    expect(record).toMatchObject({
      tool: "media_image_create",
      arguments: {
        path: { source: 0 },
        operations: [
          { op: "trim", alpha_at_least: 1 },
          { op: "flatten", color: "#aabbcc" },
        ],
        format: "png",
        name: "image",
        max_size_bytes: 10_000,
      },
      sources: [{ name: "cutout.png", size_bytes: statSync(path).size, sha256: sha256(readFileSync(path)) }],
      files: [{ name: "image.png", size_bytes: file.size_bytes, sha256: file.sha256 }],
      programs: [],
      measures: {
        "image.png": {
          kind: "png",
          width: file.width,
          height: file.height,
          stored: file.stored,
          pixels: file.pixels,
          alpha: file.alpha,
        },
      },
      failed: [],
      not_run: [],
    })
    expect(Object.keys(record.arguments)).toEqual(["path", "operations", "format", "name", "max_size_bytes"])
    const verified = await invoke(recordRead, { method: "verify", path: result.folder }, place.ctx())
    expect(verified).toMatchObject({ record: { state: "well_formed" }, file_count: 1, match_count: 1 })
  })
})

describe("a cap", () => {
  test("is answered, met or not, and changes nothing of the file", async () => {
    const path = putSource(place, "tones")
    const free = await create(place, { path })
    const size = free.files[0]!.size_bytes
    const met = await create(place, { path, max_size_bytes: size })
    const missed = await create(place, { path, max_size_bytes: size - 1 })
    expect(free).not.toHaveProperty("thresholds")
    expect(met.thresholds).toEqual([{ name: "max_size_bytes", given: size, measured: size, met: true }])
    expect(missed.thresholds).toEqual([{ name: "max_size_bytes", given: size - 1, measured: size, met: false }])
    expect(new Set([free, met, missed].map(({ files }) => files[0]!.sha256)).size).toBe(1)
  })
})

describe("what a call leaves alone", () => {
  test("is its source, and what an earlier call made", async () => {
    const path = putSource(place, "tones")
    const before = readFileSync(path)
    const first = await create(place, { path, operations: [{ op: "flatten", color: "#000000" }] })
    const made = readFileSync(first.files[0]!.path)
    const second = await create(place, { path })
    expect(readFileSync(path)).toEqual(before)
    expect(second.folder).not.toBe(first.folder)
    expect(folders(place)).toHaveLength(2)
    expect(readFileSync(first.files[0]!.path)).toEqual(made)
  })
})
