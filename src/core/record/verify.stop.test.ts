import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { isAbortError } from "../errors"
import { STILLS, makeVerifyingPlace, type VerifyingPlace } from "./verify.testing"

let place: VerifyingPlace

beforeEach(async () => {
  place = await makeVerifyingPlace()
})

afterEach(() => place.remove())

/** Whether the tests run as an account that reads what its permissions deny, which nothing here can then deny. */
const READS_ALL = process.getuid?.() === 0

describe("a verification that does not reach its end", () => {
  test("says that the record was not read where the time passed first, and holds nothing against it", async () => {
    // Also of a folder that holds no record: nothing was looked at, so nothing is said to be absent.
    for (const path of [place.folder, place.work]) {
      const result = await place.verify({ path, record_sha256: place.made.record_sha256 }, {}, 0)
      expect([path, result.record]).toEqual([path, { state: "not_reached" }])
      expect(result.absent).toEqual({ files: "record_unread", unnamed: "record_unread" })
      expect(result.not_run).toEqual([
        {
          what: "record",
          reason: "time_limit",
          detail: "The call's time of 0 seconds passed before the record was read to its end.",
        },
      ])
      expect([result.file_count, result.failed]).toEqual([undefined, []])
    }
  })

  test("judges the folder and the files a caller names whatever the call's time, and compares none in none", async () => {
    const result = await place.verify({ sources: ["clip.mp4"] }, {}, 0)
    expect(result.record).toEqual({ state: "not_reached" })
    expect(result.absent).toEqual({ files: "record_unread", unnamed: "record_unread", sources: "record_unread" })
    expect([result.given, result.sources]).toEqual([undefined, undefined])
    // What a call may not read, or what is not there, fails the call in no time as in any.
    const refused = (more: { path?: string; sources?: string[] }): Promise<unknown> =>
      place.verify(more, {}, 0).catch((error: unknown) => error)
    expect(await refused({ sources: ["absent.mp4"] })).toMatchObject({
      code: "not_found",
      details: { argument: "sources", index: 0 },
    })
    expect(await refused({ path: "absent" })).toMatchObject({ code: "not_found" })
    expect(await refused({ path: place.elsewhere })).toMatchObject({ code: "forbidden" })
  })

  test("gives no result where the call was cancelled, whatever the folder holds", async () => {
    const cancelled = new AbortController()
    cancelled.abort()
    // A folder with its record, one without, and one that is not there.
    for (const path of [place.folder, place.work, "absent"]) {
      const error = await place.verify({ path }, { signal: cancelled.signal }).catch((e: unknown) => e)
      expect([path, isAbortError(error)]).toEqual([path, true])
    }
  })

  test.skipIf(READS_ALL)("lists a file it could not read as failed, never as one that matches or differs", async () => {
    chmodSync(join(place.folder, STILLS[1]!), 0o000)
    try {
      const result = await place.verify()
      expect(result).toMatchObject({ file_count: 3, match_count: 2 })
      expect(result.files?.[0]).toEqual({ name: STILLS[1]!, state: "unread" })
      expect(result.failed).toEqual([
        { what: "files", reason: "unread", count: 1, detail: "A file could not be opened, or not read to its end." },
      ])
    } finally {
      chmodSync(join(place.folder, STILLS[1]!), 0o600)
    }
  })

  test.skipIf(READS_ALL)(
    "says that the record could not be read, and that the folder could not be listed",
    async () => {
      chmodSync(join(place.folder, "record.json"), 0o000)
      const unread = await place.verify({ record_sha256: place.made.record_sha256 })
      chmodSync(join(place.folder, "record.json"), 0o600)
      expect(unread.record).toEqual({ state: "unread" })
      expect(unread.absent).toEqual({ files: "record_unread", unnamed: "record_unread" })
      expect(unread.failed.map(({ what, reason }) => ({ what, reason }))).toEqual([
        { what: "record", reason: "unread" },
      ])
      // A folder that may be searched and not listed: its files are compared, and what else it holds is not told.
      chmodSync(place.folder, 0o300)
      try {
        const result = await place.verify()
        expect(result).toMatchObject({ file_count: 3, match_count: 3 })
        expect([result.unnamed_count, result.unnamed]).toEqual([undefined, undefined])
        expect(result.failed).toEqual([
          { what: "unnamed", reason: "unread", detail: "The folder could not be listed." },
        ])
      } finally {
        chmodSync(place.folder, 0o700)
      }
    },
  )
})

describe("a result that is cut", () => {
  test("keeps its counts whole, and the files that do not match before those that do", async () => {
    writeFileSync(join(place.folder, STILLS[2]!), "changed")
    for (const name of ["x.txt", "y.txt", "z.txt"]) writeFileSync(join(place.folder, name), name)
    const result = await place.verify({ limit: 1, sources: ["clip.mp4", "clip.mp4"] })
    expect(result).toMatchObject({ file_count: 3, match_count: 2, unnamed_count: 3, source_count: 1 })
    expect(result.files).toEqual([{ name: STILLS[2]!, state: "differ", differs_in: "size", size_bytes: 7 }])
    expect(result.unnamed).toHaveLength(1)
    expect(result.given).toHaveLength(1)
    expect(result.cut).toEqual({ files: 2, unnamed: 2, given: 1 })
  })

  test("stays within the bytes a result takes, by leaving out what its counts still count", async () => {
    // Names that take six bytes of JSON to a character: more of them than a result holds, though the limit lets
    // them all through.
    const name = (at: number): string => `${String(at).padStart(3, "0")}-${"\u0001".repeat(220)}`
    for (let at = 0; at < 300; at++) writeFileSync(join(place.folder, name(at)), "")
    const result = await place.verify({ limit: 200 })
    expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThanOrEqual(65_536)
    expect(result).toMatchObject({ file_count: 3, match_count: 3, unnamed_count: 300 })
    expect(result.files).toHaveLength(3)
    expect(result.unnamed!.length).toBeGreaterThan(0)
    expect(result.unnamed!.length).toBeLessThan(200)
    expect(result.cut).toEqual({ unnamed: 300 - result.unnamed!.length })
  })

  test("carries a name the record does not name as an excerpt", async () => {
    const long = `${"n".repeat(240)}.txt`
    writeFileSync(join(place.folder, long), "")
    const { unnamed } = await place.verify()
    expect(unnamed).toEqual([{ name: `${"n".repeat(199)}…`, kind: "file" }])
  })
})

describe("a folder that is not held against a record", () => {
  const refusal = (path: string, more = {}): Promise<unknown> =>
    place.verify({ path }, more).catch((error: unknown) => error)

  test("is one a call may not read, which is refused in the same words whatever is there", async () => {
    mkdirSync(join(place.elsewhere, "made"))
    for (const path of [join(place.elsewhere, "made"), join(place.elsewhere, "absent"), "../elsewhere/made", "/"]) {
      expect([path, await refusal(path)]).toEqual([
        path,
        expect.objectContaining({ code: "forbidden", details: { setting: "input_dirs" } }),
      ])
    }
    // A directory the tools keep their own files in is none either, though it lies in one a call may read.
    expect(await refusal(place.folder, { ownDir: place.folder })).toMatchObject({ code: "forbidden" })
  })

  test("is a link, a file, nothing, or no path at all", async () => {
    symlinkSync(place.folder, join(place.work, "to-folder"))
    expect(await refusal("to-folder")).toMatchObject({ code: "invalid_argument" })
    expect(await refusal(join("to-folder", "inner"))).toMatchObject({ code: "invalid_argument" })
    expect(await refusal("clip.mp4")).toMatchObject({
      code: "invalid_argument",
      message: "The path is no folder: it is a file or something else.",
    })
    expect(await refusal("absent")).toMatchObject({ code: "not_found", message: "No folder is at the path." })
    expect(await refusal("https://example.org/made")).toMatchObject({
      code: "invalid_argument",
      message: "A folder is named by a path, never a URL.",
    })
  })

  test("is read where a call may read: the output directory, with no directory added", async () => {
    // The folder lies in the output directory, which is outside the working directory.
    expect(place.folder.startsWith(place.work)).toBe(false)
    expect(await place.verify()).toMatchObject({ file_count: 3, match_count: 3 })
    // The working directory itself is a folder like any other, and holds no record.
    expect((await place.verify({ path: "." })).record).toEqual({ state: "absent" })
    expect((await place.verify({ path: `${place.folder}/` })).path).toBe(place.folder)
  })
})
