import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdirSync, symlinkSync } from "node:fs"
import { join } from "node:path"
import { MAX_PATH_LENGTH } from "../judged"
import { contextOf, makePlace, runsOf, type Place } from "../programs/programs.testing"
import { fakeFfprobe, put, putBytes } from "./file.testing"
import { read, refusal } from "./read.testing"

let place: Place

beforeEach(() => {
  place = makePlace()
  fakeFfprobe(place, "clip.mp4")
})

afterEach(() => place.remove())

const NO_KIND =
  "The file is none of the kinds the tools read: PNG, JPEG, GIF, WebP, ICO, SVG, WAV, FLAC, MP3, AAC in ADTS, Ogg, MP4, QuickTime, Matroska or WebM. A kind is told from a file's bytes, never from its name."

describe("a file the read refuses", () => {
  test("is one that is no media file, whatever it is named", async () => {
    const path = putBytes(place, "notes.mp4", "ffconcat version 1.0\nfile /etc/hosts\n")
    expect(await refusal(place, { path })).toMatchObject({ code: "invalid_argument", message: NO_KIND })
    expect(await refusal(place, { path: putBytes(place, "empty.png", "") })).toMatchObject({
      code: "invalid_argument",
      message: NO_KIND,
    })
  })

  test("is a still picture in the boxes of an MP4", async () => {
    const error = await refusal(place, { path: put(place, "still.avif") })
    expect(error).toMatchObject({
      code: "invalid_argument",
      message: `${NO_KIND} It has the boxes of an MP4 and no whole \`moov\` box among them: a still picture in those boxes (AVIF, HEIF) is not read, and neither is a movie that ends before the end of its \`moov\`.`,
    })
  })

  test("is a link, wherever it leads", async () => {
    const target = put(place, "clip.mp4")
    const link = join(place.cwd, "link.mp4")
    symlinkSync(target, link)
    expect(await refusal(place, { path: link })).toMatchObject({
      code: "invalid_argument",
      message:
        "The path is no plain file (it is a link, a directory or something else), and a file is never read through a link.",
    })
  })

  test("is a path outside the directories a call may read", async () => {
    const outside = putBytes({ ...place, cwd: place.root }, "outside.mp4", "x")
    for (const path of [outside, "../outside.mp4", "/etc/hosts"]) {
      expect([path, await refusal(place, { path })]).toEqual([path, expect.objectContaining({ code: "forbidden" })])
    }
  })

  test("is one a directory of the input_dirs setting does not hold either, and is read where it does", async () => {
    const other = makePlace()
    try {
      const path = put(other, "clip.mp4")
      expect(await refusal(place, { path })).toMatchObject({ code: "forbidden" })
      const allowed = contextOf(place, [place.bin], { input_dirs: [other.cwd] })
      expect(await read(place, { path }, allowed)).toMatchObject({ kind: "mp4", path, stream_count: 2 })
    } finally {
      other.remove()
    }
  })

  test("is read from the output directory with no input_dirs set, once that directory is there", async () => {
    const other = makePlace()
    try {
      const saved = join(other.cwd, "saved")
      const path = join(saved, "clip.mp4")
      const writing = contextOf(place, [place.bin], { output_dir: saved })
      expect(await refusal(place, { path }, writing)).toMatchObject({ code: "forbidden" })
      mkdirSync(saved)
      expect(put({ ...other, cwd: saved }, "clip.mp4")).toBe(path)
      expect(await read(place, { path }, writing)).toMatchObject({ kind: "mp4", path, stream_count: 2 })
      // Below it a file is reached by names alone, as below every directory a call may read.
      symlinkSync(path, join(saved, "link.mp4"))
      expect(await refusal(place, { path: join(saved, "link.mp4") }, writing)).toMatchObject({
        code: "invalid_argument",
      })
    } finally {
      other.remove()
    }
  })

  test("is a URL, a directory and a file that is not there", async () => {
    expect(await refusal(place, { path: "https://example.com/clip.mp4" })).toMatchObject({
      code: "invalid_argument",
      message: "A file is named by a path, never a URL.",
    })
    mkdirSync(join(place.cwd, "clips"))
    expect(await refusal(place, { path: "clips" })).toMatchObject({
      code: "invalid_argument",
      message:
        "The path is no plain file (it is a link, a directory or something else), and a file is never read through a link.",
    })
    expect(await refusal(place, { path: "clips/" })).toMatchObject({
      code: "invalid_argument",
      message: "The path names a directory, not a file.",
    })
    expect(await refusal(place, { path: "missing.mp4" })).toMatchObject({
      code: "not_found",
      message: "No file is at the path.",
    })
  })

  test("runs no program", async () => {
    await refusal(place, { path: putBytes(place, "notes.mp4", "text") })
    await refusal(place, { path: put(place, "still.avif") })
    await refusal(place, { path: "/etc/hosts" })
    expect(runsOf(place.bin, "ffprobe")).toEqual([])
  })
})

describe("a call the read refuses", () => {
  test("is one with an argument it does not have", async () => {
    const path = put(place, "clip.mp4")
    for (const more of [{ output: "x" }, { ffprobe_path: "/bin/sh" }, { demuxer: "concat" }, { args: ["-f"] }]) {
      const [name] = Object.keys(more)
      expect(await refusal(place, { path, ...more })).toMatchObject({
        code: "invalid_argument",
        message: `Invalid arguments for media_file_read: ${name}: unknown argument`,
      })
    }
  })

  test("is one with no method, or with a method the read does not have", async () => {
    const path = put(place, "clip.mp4")
    for (const method of [undefined, "measure", "PROBE", 1]) {
      expect(await refusal(place, { path, method })).toMatchObject({ code: "invalid_argument" })
    }
  })

  test("is one with no path, or a limit out of its range", async () => {
    expect(await refusal(place, {})).toMatchObject({ code: "invalid_argument" })
    expect(await refusal(place, { path: "" })).toMatchObject({ code: "invalid_argument" })
    expect(await refusal(place, { path: "a".repeat(MAX_PATH_LENGTH + 1) })).toMatchObject({ code: "invalid_argument" })
    const path = put(place, "clip.mp4")
    for (const limit of [0, 201, 1.5, "50"]) {
      expect(await refusal(place, { path, limit })).toMatchObject({ code: "invalid_argument" })
    }
    expect(await read(place, { path, limit: 200 })).toMatchObject({ stream_count: 2 })
  })
})
