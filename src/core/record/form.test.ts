import { describe, expect, test } from "bun:test"
import { MAX_FILES_WRITTEN } from "../output/folder"
import { MAX_SOURCES, MAX_SOURCE_NAME_LENGTH, readRecord, type MediaRecord } from "./form"
import { HASH, problems, record } from "./form.testing"

describe("the form of a record", () => {
  test("takes a record as a tool writes it, and gives it back key for key", () => {
    const read = readRecord(record())
    expect(read).toEqual({ record: record() as MediaRecord })
    expect(Object.keys("record" in read ? read.record : {})).toEqual([
      "record_version",
      "tool",
      "package_version",
      "arguments",
      "sources",
      "files",
      "programs",
      "measures",
      "failed",
      "not_run",
    ])
  })

  test("takes a record with no source, no program and nothing measured", () => {
    expect(problems(record({ sources: [], programs: [], measures: {}, arguments: {}, not_run: [] }))).toEqual([])
  })

  test("refuses a version it does not know, a part that is missing and a part it does not know", () => {
    expect(problems(record({ record_version: 2 }))).toEqual(["record_version"])
    expect(problems(record({ record_version: "1" }))).toEqual(["record_version"])
    const { measures: _measures, ...without } = record()
    expect(problems(without)).toEqual(["measures"])
    expect(problems(record({ approved_by: "someone" }))).toEqual([""])
    expect(problems(record({ created: "2026-12-16T10:15:00Z" }))).toEqual([""])
  })

  test("says what is wrong, and where", () => {
    const read = readRecord(record({ files: [{ name: "a.png", size_bytes: -1, sha256: HASH }] }))
    expect(read).toEqual({ problems: [{ at: "files.0.size_bytes", problem: expect.any(String) }] })
  })

  test("refuses a file's name that is no name of a call's file, and one that would leave the folder", () => {
    const names = ["../a.png", "sub/a.png", "/a.png", "A.png", ".hidden", "a b.png", "", "a\u0000.png", "record.json"]
    for (const name of names) {
      const files = [{ name, size_bytes: 1, sha256: HASH }]
      expect([name, problems(record({ files }))]).toEqual([name, ["files.0.name"]])
    }
  })

  test("refuses two files of one name, no file at all, and more files than a call writes", () => {
    const file = (name: string) => ({ name, size_bytes: 1, sha256: HASH })
    expect(problems(record({ files: [file("a.png"), file("b.png"), file("a.png")] }))).toEqual(["files.2.name"])
    expect(problems(record({ files: [] }))).toEqual(["files"])
    const many = Array.from({ length: MAX_FILES_WRITTEN + 1 }, (_, at) => file(`f-${at}.png`))
    expect(problems(record({ files: many }))).toEqual(["files"])
    expect(problems(record({ files: many.slice(1) }))).toEqual([])
  })

  test("refuses a size that is no count of bytes, and a hash that is no SHA-256 in lowercase", () => {
    for (const size_bytes of [-1, 1.5, "120", null]) {
      const files = [{ name: "a.png", size_bytes, sha256: HASH }]
      expect(problems(record({ files }))).toEqual(["files.0.size_bytes"])
    }
    for (const sha256 of [HASH.slice(1), HASH.toUpperCase(), `${HASH}0`, "", 7]) {
      const sources = [{ name: "clip.mp4", size_bytes: 1, sha256 }]
      expect(problems(record({ sources }))).toEqual(["sources.0.sha256"])
    }
  })

  test("refuses a source named with its directory, and more sources than a call reads", () => {
    const long = "n".repeat(MAX_SOURCE_NAME_LENGTH + 1)
    for (const name of ["dir/clip.mp4", "/abs/clip.mp4", "", ".", "..", "a\u0000b", long]) {
      const sources = [{ name, size_bytes: 1, sha256: HASH }]
      expect([name, problems(record({ sources }))]).toEqual([name, ["sources.0.name"]])
    }
    const many = Array.from({ length: MAX_SOURCES + 1 }, () => ({ name: "clip.mp4", size_bytes: 1, sha256: HASH }))
    expect(problems(record({ sources: many }))).toEqual(["sources"])
    // Two sources can have one name: they lay in two directories.
    expect(problems(record({ sources: many.slice(1) }))).toEqual([])
    // A name is the one the file had where the call ran, where a name holds anything but a `/`.
    for (const name of ["a\\b.mp4", "C:\\clips\\a.mp4", "…", " "]) {
      expect([name, problems(record({ sources: [{ name, size_bytes: 1, sha256: HASH }] }))]).toEqual([name, []])
    }
  })

  test("refuses a tool that has no ID of a tool, and a version that is more than one word", () => {
    const long = `media_${"a".repeat(30)}_create`
    for (const tool of ["", "still", "media_still", "Media_still_create", "media still create", long]) {
      expect([tool, problems(record({ tool }))]).toEqual([tool, ["tool"]])
    }
    for (const package_version of ["", "1.2.3 built at home", "v".repeat(201), "/private/build", "1.2.3\\x", 1]) {
      expect([package_version, problems(record({ package_version }))]).toEqual([package_version, ["package_version"]])
    }
    expect(problems(record({ package_version: "0.0.0-unbuilt" }))).toEqual([])
  })

  test("refuses a program without its version, with more than its name and its version, or by more than a word", () => {
    expect(problems(record({ programs: [{ name: "ffmpeg" }] }))).toEqual(["programs.0.version"])
    expect(problems(record({ programs: [{ name: "ffmpeg", version: "8", path: "/bin/ffmpeg" }] }))).toEqual([
      "programs.0",
    ])
    expect(problems(record({ programs: [{ name: "/bin/ffmpeg", version: "8" }] }))).toEqual(["programs.0.name"])
    for (const version of ["8.1.2 Copyright", "/opt/bin/ffmpeg", "8.1.2/local", "C:\\builds\\8", "v".repeat(201)]) {
      expect([version, problems(record({ programs: [{ name: "ffmpeg", version }] }))]).toEqual([
        version,
        ["programs.0.version"],
      ])
    }
    const builds = ["N-118193-g5f38c82536-20250105", "7:6.1.1-3ubuntu5+esm1", "2.60.0"]
    for (const version of builds)
      expect(problems(record({ programs: [{ name: "rsvg-convert", version }] }))).toEqual([])
  })
})

describe("what a record's arguments hold", () => {
  test("is the caller's, as it was given: a text that names a path, and an argument named as a path is", () => {
    const given = {
      // A call of one argument, which is named as a source or a file is in the arguments of another.
      file: { source: 0 },
      labels: ["clips/a.mp4", "/home/a b/clips/a.mp4"],
      source: "auto",
      nested: { "a/b": [{ file: "still-0001.png" }, null, true] },
    }
    expect(readRecord(record({ arguments: given }))).toEqual({ record: record({ arguments: given }) as MediaRecord })
    for (const alone of [{ file: { source: 0 } }, { source: { source: 0 } }, { file: "a.png" }, { source: 9 }]) {
      expect(readRecord(record({ arguments: alone }))).toEqual({ record: record({ arguments: alone }) as MediaRecord })
    }
  })

  test("is an object of what JSON holds", () => {
    expect(problems(record({ arguments: [1, 2] }))).toEqual(["arguments"])
    expect(problems(record({ arguments: "path" }))).toEqual(["arguments"])
    expect(problems(record({ arguments: { peak: Number.NaN } }))).not.toEqual([])
  })
})

describe("what a tool states of its own in a record", () => {
  test("holds no / and no \\, in a text or in a key, however deep", () => {
    expect(problems(record({ measures: { from: "/home/a/clip.mp4" } }))).toEqual(["measures.from"])
    expect(problems(record({ measures: { from: "C:\\work\\clip.mp4" } }))).toEqual(["measures.from"])
    expect(problems(record({ measures: { "a\\b": 1 } }))).toEqual(["measures.a\\b"])
    expect(problems(record({ measures: { from: "deep/clip.mp4: Invalid data" } }))).toEqual(["measures.from"])
    expect(problems(record({ measures: { "a.png": [{ method: ["read", "x/y"] }] } }))).toEqual([
      "measures.a.png.0.method.1",
    ])
    expect(problems(record({ measures: { "dir/a.png": { width: 1 } } }))).toEqual(["measures.dir/a.png"])
    expect(problems(record({ measures: { ratio: { num: 16, den: 9 }, note: "16 to 9, and no more" } }))).toEqual([])
  })

  test("is an object, whatever it holds", () => {
    expect(problems(record({ measures: [1, 2] }))).toEqual(["measures"])
    expect(problems(record({ measures: null }))).toEqual(["measures"])
    expect(problems(record({ measures: { peak: Number.NaN } }))).not.toEqual([])
  })

  test("lists what failed or did not run by what it was and why, each a word", () => {
    for (const part of ["failed", "not_run"]) {
      expect(problems(record({ [part]: [{ what: "sheet", reason: "time_limit" }] }))).toEqual([])
      expect(problems(record({ [part]: [{ what: "sheet" }] }))).toEqual([`${part}.0.reason`])
      expect(problems(record({ [part]: [{ reason: "time_limit" }] }))).toEqual([`${part}.0.what`])
      expect(problems(record({ [part]: ["a text"] }))).toEqual([`${part}.0`])
      expect(problems(record({ [part]: [{ what: "The sheet", reason: "time_limit" }] }))).toEqual([`${part}.0.what`])
      expect(problems(record({ [part]: [{ what: "sheet", reason: "It took too long." }] }))).toEqual([
        `${part}.0.reason`,
      ])
    }
  })

  test("has no place for a sentence there, nor for anything else a result says of it", () => {
    const entry = { what: "sheet", reason: "program_missing", program: "ffmpeg" }
    expect(problems(record({ not_run: [{ ...entry, detail: "ffmpeg is in no directory of PATH." }] }))).toEqual([
      "not_run.0",
    ])
    expect(problems(record({ failed: [{ ...entry, reported: ["a line"] }] }))).toEqual(["failed.0"])
    expect(problems(record({ not_run: [{ ...entry, program: "/opt/bin/ffmpeg" }] }))).toEqual(["not_run.0.program"])
    expect(problems(record({ not_run: [{ ...entry, lacks: ["encoder /usr/lib/x"] }] }))).toEqual(["not_run.0.lacks.0"])
    expect(problems(record({ not_run: [{ ...entry, lacks: ["encoder C:\\x"] }] }))).toEqual(["not_run.0.lacks.0"])
    expect(problems(record({ not_run: [{ ...entry, index: -1 }] }))).toEqual(["not_run.0.index"])
    expect(problems(record({ not_run: [{ ...entry, index: 1.5 }] }))).toEqual(["not_run.0.index"])
  })
})
