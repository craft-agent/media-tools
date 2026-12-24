import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { z } from "zod"
import { readRecord, type MediaRecord } from "../record/form"
import { AT, bytes, modeOf, namesIn, pause, sha256 } from "./output.testing"
import { notDoneOf } from "./record"
import { TOOL, makeRecordingPlace, statement, type RecordingPlace } from "./record.testing"
import { standIn } from "./sources.testing"
import { writerResult, writtenFile } from "./writer"

let place: RecordingPlace

beforeEach(() => {
  place = makeRecordingPlace()
})

afterEach(() => place.end())

describe("the record of a call", () => {
  test("is written last, beside the files, in its form", async () => {
    const recording = place.start()
    const clip = await recording.source(await place.source("clip one.MP4", "the clip"))
    await recording.write("still-0001.png", bytes("one"))
    await recording.write("still-0002.png", bytes("two!"))
    const recorded = await recording.finish({
      arguments: { path: clip, times: [0, 1.5], format: "png" },
      programs: [{ name: "ffmpeg", version: "8.1.2" }],
      measures: { "still-0001.png": { kind: "png", width: 64 } },
      not_run: [{ what: "sheet", reason: "time_limit" }],
    })
    expect(namesIn(place.folder())).toEqual(["record.json", "still-0001.png", "still-0002.png"])
    expect(modeOf(join(place.folder(), "record.json"))).toBe("600")
    const text = readFileSync(join(place.folder(), "record.json"), "utf8")
    const stated: MediaRecord = {
      record_version: 1,
      tool: TOOL,
      package_version: "1.2.3",
      arguments: { path: { source: 0 }, times: [0, 1.5], format: "png" },
      sources: [{ name: "clip one.MP4", size_bytes: 8, sha256: sha256("the clip") }],
      files: [
        { name: "still-0001.png", size_bytes: 3, sha256: sha256("one") },
        { name: "still-0002.png", size_bytes: 4, sha256: sha256("two!") },
      ],
      programs: [{ name: "ffmpeg", version: "8.1.2" }],
      measures: { "still-0001.png": { kind: "png", width: 64 } },
      failed: [],
      not_run: [{ what: "sheet", reason: "time_limit" }],
    }
    expect(JSON.parse(text)).toEqual(stated)
    // The bytes are JSON of two spaces to a level with a line's end after it, and a read finds them well formed.
    expect(text).toBe(`${JSON.stringify(stated, null, 2)}\n`)
    expect(readRecord(JSON.parse(text))).toEqual({ record: stated })
    expect(recorded).toEqual({
      folder: place.folder(),
      record: join(place.folder(), "record.json"),
      record_sha256: sha256(text),
      files: [
        { name: "still-0001.png", path: join(place.folder(), "still-0001.png"), size_bytes: 3, sha256: sha256("one") },
        { name: "still-0002.png", path: join(place.folder(), "still-0002.png"), size_bytes: 4, sha256: sha256("two!") },
      ],
    })
  })

  test("comes with what a writer's result gives of the call, in the form every writer shares", async () => {
    const recording = place.start()
    await recording.write("a.png", bytes("one"))
    const recorded = await recording.finish(statement())
    const result = z.strictObject({ ...writerResult, files: z.array(writtenFile) })
    expect(result.parse(recorded)).toEqual(recorded)
    expect(Object.keys(recorded)).toEqual(["folder", "record", "record_sha256", "files"])
    expect(Object.keys(recorded.files[0]!)).toEqual(["name", "path", "size_bytes", "sha256"])
  })

  test("names the files the call wrote, whatever is done to the list it gives of them", async () => {
    const recording = place.start()
    const written = await recording.write("a.png", bytes("one"))
    const other = { name: "b.png", size_bytes: 0, sha256: "0".repeat(64) }
    expect(() => Object.assign(recording.files, { 0: other })).toThrow()
    expect(recording.recorded).toBe(false)
    const { record } = await recording.finish(statement())
    expect(recording.recorded).toBe(true)
    expect(JSON.parse(readFileSync(record, "utf8")).files).toEqual([written])
    expect(recording.files).toEqual([written])
  })

  test("names every file and source the call has by then, also those it did not wait for", async () => {
    const recording = place.start()
    const clip = await place.source("clip.mp4", "the clip")
    // Nothing is waited for before the record is asked for.
    const taken = recording.source(clip)
    const written = [recording.write("a.png", bytes("one")), recording.write("b.png", bytes("two"))]
    const { record } = await recording.finish(statement())
    const stated = JSON.parse(readFileSync(record, "utf8"))
    expect(stated.sources.map((each: { name: string }) => each.name)).toEqual(["clip.mp4"])
    expect(stated.files.map((each: { name: string }) => each.name)).toEqual(["a.png", "b.png"])
    expect(await taken).toEqual({ source: 0 })
    expect(await Promise.all(written)).toHaveLength(2)
  })

  test("is the same, byte for byte, for two calls that made the same from the same", async () => {
    const texts = []
    for (const at of [AT, new Date(AT.getTime() + 60_000)]) {
      const recording = place.start({}, at)
      // The sources are asked for together: they stand in the order they were asked for, whichever is read first.
      const files = [await place.source("large.bin", new Uint8Array(300_000)), await place.source("small.bin", "small")]
      const [large, small] = await Promise.all(files.map((file) => recording.source(file)))
      await recording.write("a.png", bytes("one"))
      const { record } = await recording.finish(statement({ arguments: { paths: [large!, small!] } }))
      texts.push(readFileSync(record, "utf8"))
    }
    expect(texts[1]).toBe(texts[0]!)
    expect(JSON.parse(texts[0]!).arguments).toEqual({ paths: [{ source: 0 }, { source: 1 }] })
  })

  test("holds nothing of where it was made, and no time", async () => {
    const recording = place.start()
    const clip = await recording.source(await place.source("clip.mp4", "the clip", join(place.work, "deep", "er")))
    await recording.write("a.png", bytes("one"))
    const { record } = await recording.finish(statement({ arguments: { path: clip, format: "png" } }))
    const text = readFileSync(record, "utf8")
    for (const part of [place.root, place.home, "deep", "/", "2026", "101500"]) expect(text).not.toContain(part)
  })

  test("keeps what a caller gave in the caller's own words, a text that names a path among them", async () => {
    const recording = place.start()
    const file = await place.source("clip.mp4", "the clip", join(place.work, "deep"))
    const clip = await recording.source(file)
    await recording.write("a.png", bytes("one"))
    // A caller labels a picture with the path it gave: the label is in the picture, and the record repeats it.
    const given = { path: clip, labels: ["deep/clip.mp4", file.path, "/tmp"], title: "clip.mp4" }
    const { record } = await recording.finish(statement({ arguments: given }))
    expect(JSON.parse(readFileSync(record, "utf8")).arguments).toEqual({ ...given, path: { source: 0 } })
  })

  test("is still written where the end is asked for after it: the end waits for the record", async () => {
    const recording = place.start()
    const slow = standIn("slow.bin", bytes("slow"))
    slow.hold()
    // The record waits for a source that is still being taken when the end is asked for.
    const taken = recording.source(slow.file)
    await recording.write("a.png", bytes("one"))
    const record = recording.finish(statement())
    let ended = false
    const end = recording.close().then(() => void (ended = true))
    await slow.asked(1)
    await pause()
    expect(ended).toBe(false)
    slow.release()
    expect(await taken).toEqual({ source: 0 })
    expect((await record).record).toBe(join(place.folder(), "record.json"))
    await end
    expect(recording.recorded).toBe(true)
    expect(namesIn(place.folder())).toEqual(["a.png", "record.json"])
  })
})

describe("what a record lists of what failed or did not run", () => {
  test("is what an entry of the result says in words and numbers, without its sentence", async () => {
    const entry = {
      what: "sheet",
      index: 2,
      reason: "build_lacks",
      program: "ffmpeg",
      lacks: ["encoder libwebp"],
      detail: "This build of ffmpeg (8.1.2) lacks encoder libwebp.",
    }
    expect(notDoneOf(entry)).toEqual({
      what: "sheet",
      reason: "build_lacks",
      index: 2,
      program: "ffmpeg",
      lacks: ["encoder libwebp"],
    })
    expect(notDoneOf({ what: "sheet", reason: "time_limit", detail: "The call's time passed." })).toEqual({
      what: "sheet",
      reason: "time_limit",
    })
    const recording = place.start()
    await recording.write("a.png", bytes("one"))
    const { record } = await recording.finish(statement({ failed: [notDoneOf(entry)], not_run: [notDoneOf(entry)] }))
    expect(JSON.parse(readFileSync(record, "utf8")).failed).toEqual([notDoneOf(entry)])
  })
})
