import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { STILLS, handMade, makeVerifyingPlace, recordOf, type VerifyingPlace } from "./verify.testing"

let place: VerifyingPlace

beforeEach(async () => {
  place = await makeVerifyingPlace()
})

afterEach(() => place.remove())

/** Writes a file of the working directory and gives its path. */
const file = (name: string, content: string): string => {
  const path = join(place.work, name)
  mkdirSync(join(path, ".."), { recursive: true })
  writeFileSync(path, content)
  return path
}

describe("the files a caller names against a record's sources", () => {
  test("are told to be a source, or none, by their bytes, whatever their names and wherever they lie", async () => {
    // The source where it lay, the same bytes under another name elsewhere, other bytes as long, and others.
    const copy = file("kept/renamed.mov", "the clip")
    const other = file("clip.mov", "THE CLIP")
    const none = file("notes.txt", "a longer file that is no source")
    const result = await place.verify({ sources: ["clip.mp4", copy, other, none] })
    expect(result).toMatchObject({ file_count: 3, match_count: 3, source_count: 1 })
    expect(result.given).toEqual([
      { index: 0, path: join(place.work, "clip.mp4"), size_bytes: 8, state: "source", is: [0] },
      { index: 1, path: copy, size_bytes: 8, state: "source", is: [0] },
      { index: 2, path: other, size_bytes: 8, state: "none" },
      { index: 3, path: none, size_bytes: 31, state: "none" },
    ])
    expect(result.sources).toEqual([{ index: 0, name: "clip.mp4", given: [0, 1] }])
    expect(result).toMatchObject({ failed: [], not_run: [] })
    expect(result.absent).toBeUndefined()
  })

  test("say of each source whether a file that was named is it, also where two sources hold the same bytes", async () => {
    const files = { "a.png": "a" }
    const record = recordOf(files, { "first.mp4": "same bytes", "second.mp4": "other bytes" })
    record.sources.push({ ...record.sources[0]!, name: "first again.mp4" })
    const folder = handMade(place, "made", files, record)
    const result = await place.verify({ path: folder, sources: [file("one.bin", "same bytes")] })
    expect(result.given).toEqual([
      { index: 0, path: join(place.work, "one.bin"), size_bytes: 10, state: "source", is: [0, 2] },
    ])
    expect(result.sources).toEqual([
      { index: 0, name: "first.mp4", given: [0] },
      { index: 1, name: "second.mp4", given: [] },
      { index: 2, name: "first again.mp4", given: [0] },
    ])
    expect(result.source_count).toBe(3)
  })

  test("are each told on their own: a file given twice, and a file of the folder itself", async () => {
    const still = join(place.folder, STILLS[0]!)
    const result = await place.verify({ sources: ["clip.mp4", still, "clip.mp4"] })
    expect(result.given).toEqual([
      { index: 0, path: join(place.work, "clip.mp4"), size_bytes: 8, state: "source", is: [0] },
      // A file the call wrote is no source of the call that wrote it.
      { index: 1, path: still, size_bytes: 27, state: "none" },
      { index: 2, path: join(place.work, "clip.mp4"), size_bytes: 8, state: "source", is: [0] },
    ])
    expect(result.sources).toEqual([{ index: 0, name: "clip.mp4", given: [0, 2] }])
    expect(result).toMatchObject({ file_count: 3, match_count: 3 })
  })

  test("are none of the sources of a record that names none", async () => {
    const files = { "a.png": "a" }
    const folder = handMade(place, "made", files, recordOf(files))
    const result = await place.verify({ path: folder, sources: ["clip.mp4"] })
    expect(result).toMatchObject({ source_count: 0, sources: [] })
    expect(result.given).toEqual([{ index: 0, path: join(place.work, "clip.mp4"), size_bytes: 8, state: "none" }])
  })

  test("are not compared where the folder holds no record that is well formed, which the result says", async () => {
    const folder = handMade(place, "unfinished", { "a.png": "a" })
    const result = await place.verify({ path: folder, sources: ["clip.mp4"] })
    expect(result.absent).toEqual({ files: "no_record", unnamed: "no_record", sources: "no_record" })
    expect([result.source_count, result.sources, result.given]).toEqual([undefined, undefined, undefined])
  })

  test("are judged as any file a call reads: one that may not be read fails the call, which says which", async () => {
    symlinkSync(join(place.work, "clip.mp4"), join(place.work, "to-clip"))
    const refused = async (path: string) =>
      place.verify({ sources: ["clip.mp4", path] }).catch((error: unknown) => error)
    expect(await refused("absent.mp4")).toMatchObject({
      code: "not_found",
      message: "No file is at the path.",
      details: { argument: "sources", index: 1 },
    })
    expect(await refused("to-clip")).toMatchObject({ code: "invalid_argument", details: { index: 1 } })
    expect(await refused(join(place.elsewhere, "clip.mp4"))).toMatchObject({
      code: "forbidden",
      details: { setting: "input_dirs", argument: "sources", index: 1 },
    })
    expect(await refused("https://example.org/clip.mp4")).toMatchObject({ code: "invalid_argument" })
  })
})
