import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { cpSync, existsSync, linkSync, mkdirSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { sha256 } from "../output/output.testing"
import { VERIFY_NOTE, type NotHeld, type UnnamedSaid } from "./schemas"
import {
  STILLS,
  handMade,
  makeVerifyingPlace,
  recordOf,
  textOf,
  type StandIn,
  type VerifyingPlace,
} from "./verify.testing"

let place: VerifyingPlace

beforeEach(async () => {
  place = await makeVerifyingPlace()
})

afterEach(() => place.remove())

const still = (at: number): string => join(place.folder, STILLS[at]!)
/** A copy of `unnamed` sorted by name: a result gives the names in the order the system does. */
const byName = (unnamed: readonly UnnamedSaid[]): UnnamedSaid[] =>
  [...unnamed].sort((a, b) => (a.name < b.name ? -1 : 1))

describe("a folder a call wrote, held against its record", () => {
  test("matches in every file, and holds nothing the record does not name", async () => {
    expect(await place.verify()).toEqual({
      report_version: 1,
      method: "verify",
      path: place.folder,
      record: { state: "well_formed", size_bytes: expect.any(Number), sha256: place.made.record_sha256 },
      file_count: 3,
      match_count: 3,
      files: STILLS.map((name) => ({ name, state: "match" })),
      unnamed_count: 0,
      unnamed: [],
      programs: [],
      failed: [],
      not_run: [],
      note: VERIFY_NOTE,
    })
  })

  test("verifies the same where it was copied to, and by a path relative to the working directory", async () => {
    cpSync(place.folder, join(place.work, "copied", "elsewhere"), { recursive: true })
    const moved = await place.verify({ path: "copied/elsewhere" })
    expect(moved).toEqual({ ...(await place.verify()), path: join(place.work, "copied", "elsewhere") })
  })

  test("names the file a byte of which changed, and a file that is gone as missing, not as different", async () => {
    // As long as it was, with one byte another.
    writeFileSync(still(1), "the bytes of still-0002.pnG")
    unlinkSync(still(2))
    const result = await place.verify()
    expect(result).toMatchObject({ file_count: 3, match_count: 1 })
    // Those that do not match come first, in the record's order.
    expect(result.files).toEqual([
      { name: STILLS[1]!, state: "differ", differs_in: "bytes" },
      { name: STILLS[2]!, state: "missing" },
      { name: STILLS[0]!, state: "match" },
    ])
    expect(result).toMatchObject({ unnamed_count: 0, failed: [], not_run: [] })
  })

  test("tells a file of another length by its size alone, and what is no plain file by what it is", async () => {
    writeFileSync(still(0), "longer than the bytes the record names")
    unlinkSync(still(1))
    mkdirSync(still(1))
    // A link is never followed, also where it leads to the very bytes the record names.
    writeFileSync(join(place.work, "kept.png"), "the bytes of still-0003.png")
    unlinkSync(still(2))
    symlinkSync(join(place.work, "kept.png"), still(2))
    expect((await place.verify()).files).toEqual([
      { name: STILLS[0]!, state: "differ", differs_in: "size", size_bytes: 38 },
      { name: STILLS[1]!, state: "differ", differs_in: "kind", kind: "directory" },
      { name: STILLS[2]!, state: "differ", differs_in: "kind", kind: "link" },
    ])
    unlinkSync(still(2))
    execFileSync("mkfifo", [still(2)])
    expect((await place.verify()).files?.[2]).toEqual({
      name: STILLS[2]!,
      state: "differ",
      differs_in: "kind",
      kind: "other",
    })
  })

  test("lists what the folder holds beside the record and its files, each with what it is", async () => {
    writeFileSync(join(place.folder, "notes.txt"), "a note")
    writeFileSync(join(place.folder, ".0123456789abcdef.part"), "left by a call that did not finish")
    mkdirSync(join(place.folder, "inner"))
    symlinkSync(place.work, join(place.folder, "to-work"))
    const result = await place.verify()
    expect(result).toMatchObject({ file_count: 3, match_count: 3, unnamed_count: 4 })
    expect(byName(result.unnamed!)).toEqual([
      { name: ".0123456789abcdef.part", kind: "file" },
      { name: "inner", kind: "directory" },
      { name: "notes.txt", kind: "file" },
      { name: "to-work", kind: "link" },
    ])
  })

  test("finds a file and the record under another spelling of their names where the volume does", async () => {
    // In capitals, with a long s for the s, and with one letter for the s and the t.
    const spellings = ["STILL-0001.PNG", "\u017ftill-0002.png", "\ufb06ill-0003.png"]
    spellings.forEach((spelling, at) => renameSync(still(at), join(place.folder, spelling)))
    // A volume that folds case and form finds a file under the name the record spells, and another does not.
    const found = STILLS.map((_, at) => existsSync(still(at)))
    const respelled = await place.verify()
    // One file under two spellings is one file: it matches, and is no name the record does not name.
    expect(respelled.files).toEqual([
      ...STILLS.flatMap((name, at) => (found[at] ? [] : [{ name, state: "missing" as const }])),
      ...STILLS.flatMap((name, at) => (found[at] ? [{ name, state: "match" as const }] : [])),
    ])
    expect(byName(respelled.unnamed!)).toEqual(
      byName(spellings.flatMap((name, at) => (found[at] ? [] : [{ name, kind: "file" as const }]))),
    )
    renameSync(join(place.folder, "record.json"), join(place.folder, "Record.JSON"))
    const result = await place.verify()
    if (existsSync(join(place.folder, "record.json"))) {
      expect(result.record.state).toBe("well_formed")
      expect(result).toMatchObject({ match_count: respelled.match_count, unnamed_count: respelled.unnamed_count })
    } else {
      expect(result.record).toEqual({ state: "absent" })
      expect(result.absent).toEqual({ files: "no_record", unnamed: "no_record" })
    }
  })

  test("lists a second name of a file the record names, whatever it is spelled like", async () => {
    linkSync(still(1), join(place.folder, "second-name.png"))
    // Another spelling of the record's own name beside it, which only a volume that does not fold case takes.
    const beside = (() => {
      try {
        linkSync(still(2), join(place.folder, "STILL-0003.PNG"))
        return [{ name: "STILL-0003.PNG", kind: "file" as const }]
      } catch {
        return []
      }
    })()
    const result = await place.verify()
    expect(result).toMatchObject({ file_count: 3, match_count: 3, unnamed_count: beside.length + 1 })
    expect(byName(result.unnamed!)).toEqual([...beside, { name: "second-name.png", kind: "file" as const }])
  })

  test("tells one file under two spellings from a second name of it, whatever the volume at hand does", async () => {
    const LISTED = "STILL-0001.PNG"
    /**
     * A folder that lists `LISTED` in the place of the first file's name, or beside it, and holds under it the
     * file it holds under `holds`.
     */
    const respelling =
      (beside: boolean, holds = STILLS[0]!): StandIn =>
      (folder) => ({
        async *entries() {
          for await (const entry of folder.entries()) {
            if (entry.name !== STILLS[0] || beside) yield entry
            if (entry.name === STILLS[0]) yield { ...entry, name: LISTED }
          }
        },
        open: (asked) => folder.open(asked === LISTED ? holds : asked),
      })
    const STRAY = { unnamed_count: 1, unnamed: [{ name: LISTED, kind: "file" }] }
    // As a volume that folds case lists the file: once, under the spelling it has there.
    const once = await place.verify({}, {}, undefined, respelling(false))
    expect(once).toMatchObject({ file_count: 3, match_count: 3, unnamed_count: 0, unnamed: [] })
    // As a volume that does not: under the record's spelling and under another, which is a second name of it.
    expect(await place.verify({}, {}, undefined, respelling(true))).toMatchObject({ match_count: 3, ...STRAY })
    // And a name in another spelling that holds another file is none of the record's, whatever is listed.
    expect(await place.verify({}, {}, undefined, respelling(false, STILLS[1]))).toMatchObject(STRAY)
    // What is no plain file is told once as well: as what the record's name holds, not as a name beside it.
    unlinkSync(still(0))
    mkdirSync(still(0))
    const directory = await place.verify({}, {}, undefined, respelling(false))
    expect(directory.files?.[0]).toEqual({ name: STILLS[0]!, state: "differ", differs_in: "kind", kind: "directory" })
    expect(directory).toMatchObject({ match_count: 2, unnamed_count: 0, unnamed: [] })
  })

  test("lists the names the record does not name in the folder's order, whenever each was told to be one", async () => {
    writeFileSync(join(place.folder, "notes.txt"), "a note")
    // Another spelling of a file's name comes first, and is told to be a second name once the folder is listed.
    const result = await place.verify({ limit: 1 }, {}, undefined, (folder) => ({
      async *entries() {
        yield { name: "STILL-0001.PNG", kind: "file" }
        yield { name: "notes.txt", kind: "file" }
        for await (const entry of folder.entries()) if (entry.name !== "notes.txt") yield entry
      },
      open: (asked) => folder.open(asked === "STILL-0001.PNG" ? STILLS[0]! : asked),
    }))
    expect(result).toMatchObject({ unnamed_count: 2, unnamed: [{ name: "STILL-0001.PNG", kind: "file" }] })
    expect(result.cut).toEqual({ files: 2, unnamed: 1 })
  })

  test("says whether the record is the one a caller saw", async () => {
    const same = await place.verify({ record_sha256: place.made.record_sha256 })
    expect(same.record).toMatchObject({ state: "well_formed", pinned: "same" })
    // Replaced together with its file, the folder still verifies: only the hash a caller kept tells.
    writeFileSync(still(0), "another's")
    const record = place.record()
    record.files[0] = { name: STILLS[0]!, size_bytes: 9, sha256: sha256("another's") }
    place.rewrite(record)
    const other = await place.verify({ record_sha256: place.made.record_sha256 })
    expect(other).toMatchObject({ file_count: 3, match_count: 3 })
    expect(other.record).toMatchObject({ state: "well_formed", pinned: "other" })
    expect((await place.verify()).record.pinned).toBeUndefined()
  })
})

describe("a folder whose record is none", () => {
  const NOT_HELD = (why: NotHeld) => ({ files: why, unnamed: why })

  test("holds no record: the result says so, and compares nothing", async () => {
    const folder = handMade(place, "unfinished", { "a.png": "a", ".0123456789abcdef.part": "half" })
    expect(await place.verify({ path: folder, record_sha256: "0".repeat(64) })).toEqual({
      report_version: 1,
      method: "verify",
      path: folder,
      record: { state: "absent" },
      absent: NOT_HELD("no_record"),
      programs: [],
      failed: [],
      not_run: [],
      note: VERIFY_NOTE,
    })
  })

  test("holds under the record's name what is no plain file, which is not read", async () => {
    const real = join(place.folder, "record.json")
    const folder = handMade(place, "linked", { "still-0001.png": "the bytes of still-0001.png" })
    symlinkSync(real, join(folder, "record.json"))
    expect(await place.verify({ path: folder })).toMatchObject({
      record: { state: "not_a_file", kind: "link" },
      absent: NOT_HELD("no_record"),
    })
    unlinkSync(join(folder, "record.json"))
    mkdirSync(join(folder, "record.json"))
    expect((await place.verify({ path: folder })).record).toEqual({ state: "not_a_file", kind: "directory" })
  })

  test("holds a record that is malformed: the result says what is wrong, and no file is compared", async () => {
    const files = { "a.png": "a" }
    const leaving = recordOf(files)
    leaving.files.push({ name: "../clip.mp4", size_bytes: 8, sha256: sha256("the clip") })
    const cases: [unknown, { at: string; problem: string }][] = [
      ["{ not json", { at: "", problem: "The record is no JSON." }],
      // JSON that is no object: a text, and a list.
      ['"a record"', { at: "", problem: expect.any(String) }],
      ["[]", { at: "", problem: expect.any(String) }],
      [
        { ...recordOf(files), record_version: 2 },
        { at: "record_version", problem: expect.any(String) },
      ],
      [leaving, { at: "files.1.name", problem: expect.any(String) }],
      [`${"[".repeat(200_000)}${"]".repeat(200_000)}`, { at: "", problem: expect.any(String) }],
    ]
    for (const [record, problem] of cases) {
      const text = textOf(record)
      const folder = handMade(place, "malformed", files, text)
      const result = await place.verify({ path: folder, record_sha256: sha256(text) })
      expect([problem.at, result]).toEqual([
        problem.at,
        expect.objectContaining({
          record: {
            state: "malformed",
            size_bytes: Buffer.byteLength(text),
            sha256: sha256(text),
            pinned: "same",
            problem_count: 1,
            problems: [problem],
          },
          absent: NOT_HELD("record_malformed"),
        }),
      ])
      expect(result.file_count).toBeUndefined()
      expect(result.files).toBeUndefined()
    }
  })

  test("holds a file under the record's name that is no text, or has more bytes than a record takes", async () => {
    const folder = handMade(place, "raw", { "a.png": "a" })
    writeFileSync(join(folder, "record.json"), new Uint8Array([0x7b, 0xff, 0xfe, 0x7d]))
    expect((await place.verify({ path: folder })).record).toMatchObject({
      state: "malformed",
      size_bytes: 4,
      problems: [{ at: "", problem: "The record is no text in UTF-8." }],
    })
    const large = JSON.stringify({ ...recordOf({ "a.png": "a" }), arguments: { long: "x".repeat(1_048_576) } })
    writeFileSync(join(folder, "record.json"), large)
    const result = await place.verify({ path: folder, record_sha256: sha256(large) })
    // It is hashed to its end all the same, so a caller still learns whether it is the one it saw.
    expect(result.record).toEqual({
      state: "malformed",
      size_bytes: large.length,
      sha256: sha256(large),
      pinned: "same",
      problem_count: 1,
      problems: [{ at: "", problem: "The record has more bytes than a record takes, which is 1048576." }],
    })
  })

  test("reads a record of as many bytes as a record takes, and one that starts with a byte order mark", async () => {
    const files = { "a.png": "a" }
    const padded = (bytes: number): string => {
      const bare = JSON.stringify({ ...recordOf(files), arguments: { pad: "" } })
      return JSON.stringify({ ...recordOf(files), arguments: { pad: "x".repeat(bytes - bare.length) } })
    }
    const folder = handMade(place, "bounded", files, padded(1_048_576))
    expect(await place.verify({ path: folder })).toMatchObject({
      record: { state: "well_formed", size_bytes: 1_048_576 },
      match_count: 1,
    })
    writeFileSync(join(folder, "record.json"), padded(1_048_577))
    expect((await place.verify({ path: folder })).record).toMatchObject({ state: "malformed", size_bytes: 1_048_577 })
    // The mark is no part of the JSON, and is part of the bytes the record's hash is of.
    const marked = `\uFEFF${JSON.stringify(recordOf(files))}`
    writeFileSync(join(folder, "record.json"), marked)
    expect((await place.verify({ path: folder })).record).toEqual({
      state: "well_formed",
      size_bytes: Buffer.byteLength(marked),
      sha256: sha256(marked),
    })
  })

  test("carries what is wrong with a record in a few words, whatever the record holds", async () => {
    const key = "k".repeat(5_000)
    const record = { ...recordOf({ "a.png": "a" }), measures: { [key]: "a/b", [`${key}2`]: "c/d", third: "e/f" } }
    const folder = handMade(place, "wordy", { "a.png": "a" }, record)
    const result = await place.verify({ path: folder, limit: 2 })
    expect(result.record).toMatchObject({ state: "malformed", problem_count: 3 })
    expect(result.record.problems).toHaveLength(2)
    for (const { at, problem } of result.record.problems!) {
      expect(at.length).toBeLessThanOrEqual(200)
      expect(problem.length).toBeLessThanOrEqual(200)
    }
    expect(result.cut).toEqual({ problems: 1 })
  })
})
