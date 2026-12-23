import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import type { BigIntStats } from "node:fs"
import { appendFileSync, truncateSync, writeFileSync } from "node:fs"
import type { FileHandle } from "node:fs/promises"
import type { OpenedEntry } from "../reach-folder"
import { join } from "node:path"
import { ToolError, isAbortError } from "../errors"
import { sha256 } from "../output/output.testing"
import { recordReadOutput } from "./schemas"
import {
  STILLS,
  handMade,
  makeVerifyingPlace,
  onceOpened,
  recordOf,
  type StandIn,
  type VerifyingPlace,
} from "./verify.testing"

let place: VerifyingPlace

beforeEach(async () => {
  place = await makeVerifyingPlace()
})

afterEach(() => place.remove())

const still = (at: number): string => join(place.folder, STILLS[at]!)

/** What the system tells of a file, with another size in the place of its own. */
function withSize(info: BigIntStats, size: bigint): BigIntStats {
  return Object.assign(Object.create(Object.getPrototypeOf(info)) as BigIntStats, info, { size })
}

/**
 * An open file whose every read is answered `ms` milliseconds after it was asked, as a store that is slow would
 * answer it; what is no open file stays what it is.
 */
function answeredAfter(entry: OpenedEntry, ms: number): OpenedEntry {
  if (entry.kind !== "file") return entry
  const { handle } = entry
  const slow = {
    read: async (...args: Parameters<FileHandle["read"]>) => {
      await new Promise((resolve) => setTimeout(resolve, ms))
      return handle.read(...args)
    },
    stat: (...args: Parameters<FileHandle["stat"]>) => handle.stat(...args),
    close: () => handle.close(),
  }
  return { ...entry, handle: slow as unknown as FileHandle }
}

describe("a file that changes while a call reads the folder", () => {
  test("differs in its size where it came to another length once it was opened, and in its bytes where it kept it", async () => {
    const acts: Record<string, () => void> = {
      [STILLS[0]!]: () => appendFileSync(still(0), " and more"),
      [STILLS[1]!]: () => truncateSync(still(1), 5),
      [STILLS[2]!]: () => writeFileSync(still(2), "THE BYTES OF STILL-0003.PNG"),
    }
    // Each file is as long as the record says when it is opened, and is written to before it is read.
    const result = await place.verify({}, {}, undefined, (folder) => ({
      async open(name) {
        const entry = await folder.open(name)
        acts[name]?.()
        return entry
      },
    }))
    expect(result).toMatchObject({ file_count: 3, match_count: 0 })
    expect(result.files).toEqual([
      // More bytes than the record names: the reading stops there, so how long the file is was not found out.
      { name: STILLS[0]!, state: "differ", differs_in: "size" },
      // Fewer: the size is what was read to the file's end.
      { name: STILLS[1]!, state: "differ", differs_in: "size", size_bytes: 5 },
      { name: STILLS[2]!, state: "differ", differs_in: "bytes" },
    ])
    expect(result).toMatchObject({ failed: [], not_run: [] })
  })

  test("leaves out a size that is no number a result can hold", async () => {
    const result = await place.verify({}, {}, undefined, (folder) => ({
      async open(name) {
        const entry = await folder.open(name)
        return name === STILLS[1] && entry.kind === "file" ? { ...entry, info: withSize(entry.info, 2n ** 60n) } : entry
      },
    }))
    expect(result.files?.[0]).toEqual({ name: STILLS[1]!, state: "differ", differs_in: "size" })
    expect(recordReadOutput.parse(result)).toEqual(result)
  })

  test("holds a given file against the sources as it is when it is compared, not as the call opened it", async () => {
    const files = { "a.png": "a" }
    const record = recordOf(files, { "first.mp4": "same bytes", "longer.mp4": "same bytes and more" })
    const folder = handMade(place, "made", files, record)
    const given = join(place.work, "one.bin")
    writeFileSync(given, "same bytes")
    // The given files are open before the record is: the file grows between its opening and its comparison.
    const grows = onceOpened("record.json", () => appendFileSync(given, " and more"))
    const result = await place.verify({ path: folder, sources: [given] }, {}, undefined, grows)
    expect(result.given).toEqual([{ index: 0, path: given, size_bytes: 19, state: "source", is: [1] }])
    expect(result.sources).toEqual([
      { index: 0, name: "first.mp4", given: [] },
      { index: 1, name: "longer.mp4", given: [0] },
    ])
  })
})

describe("a call whose time passes while it reads", () => {
  /** The time a test gives a call: long for what comes before the read a test holds, which takes a few reads. */
  const TIME_MS = 1000
  /** How long a held read takes to be answered: past the call's time. */
  const LATE_MS = TIME_MS + 50

  test("stops between two reads of a file, compares nothing after it, and starts nothing more", async () => {
    const opened: string[] = []
    let listings = 0
    const standIn: StandIn = (folder) => ({
      async open(name) {
        opened.push(name)
        const entry = await folder.open(name)
        // The file's first read is answered once the call's time has passed.
        return name === STILLS[1] ? answeredAfter(entry, LATE_MS) : entry
      },
      entries() {
        listings += 1
        return folder.entries()
      },
    })
    const result = await place.verify({ sources: ["clip.mp4"] }, {}, TIME_MS, standIn)
    expect(result).toMatchObject({ file_count: 3, match_count: 1 })
    expect(result.files).toEqual([
      { name: STILLS[1]!, state: "not_reached" },
      { name: STILLS[2]!, state: "not_reached" },
      { name: STILLS[0]!, state: "match" },
    ])
    // What came after it was not started: no file opened, the folder not listed, no given file compared.
    expect(opened).toEqual(["record.json", STILLS[0]!, STILLS[1]!])
    expect(listings).toBe(0)
    expect([result.unnamed_count, result.unnamed]).toEqual([undefined, undefined])
    expect(result.given).toEqual([
      { index: 0, path: join(place.work, "clip.mp4"), size_bytes: 8, state: "not_reached" },
    ])
    expect(result.not_run).toEqual([
      {
        what: "files",
        reason: "time_limit",
        count: 2,
        detail: "The call's time of 1 seconds passed before every file was compared.",
      },
      {
        what: "unnamed",
        reason: "time_limit",
        detail: "The call's time of 1 seconds passed before every name in the folder was told.",
      },
      {
        what: "sources",
        reason: "time_limit",
        count: 1,
        detail: "The call's time of 1 seconds passed before every file was compared.",
      },
    ])
    expect(result.failed).toEqual([])
  })

  test("says what a read found also where the time passed while the read was answered", async () => {
    const result = await place.verify({}, {}, TIME_MS, (folder) => ({
      async open(name) {
        const entry = await folder.open(name)
        if (name !== STILLS[2]) return entry
        // The file has more bytes than its record names by the time it is read, and the read is answered late.
        appendFileSync(still(2), " and more")
        return answeredAfter(entry, LATE_MS)
      },
    }))
    // More bytes than the record names were read, which is so whatever the time did; the rest was not reached.
    expect(result.files?.[0]).toEqual({ name: STILLS[2]!, state: "differ", differs_in: "size" })
    expect(result).toMatchObject({ file_count: 3, match_count: 2 })
    expect(result.not_run.map(({ what }) => what)).toEqual(["unnamed"])
  })

  test("gives no name of a folder whose names were not all told in the call's time", async () => {
    writeFileSync(join(place.folder, "notes.txt"), "a note")
    const result = await place.verify({ sources: ["clip.mp4"] }, {}, TIME_MS, (folder) => ({
      // The folder gives its second name once the call's time has passed.
      async *entries() {
        let given = 0
        for await (const entry of folder.entries()) {
          if (given++ === 1) await new Promise((resolve) => setTimeout(resolve, LATE_MS))
          yield entry
        }
      },
    }))
    expect(result).toMatchObject({ file_count: 3, match_count: 3 })
    // Some names would read as all of them, so none is given, and no count.
    expect([result.unnamed_count, result.unnamed]).toEqual([undefined, undefined])
    expect(result.not_run.map(({ what, count }) => ({ what, count }))).toEqual([
      { what: "unnamed", count: undefined },
      { what: "sources", count: 1 },
    ])
  })
})

describe("a call that is cancelled while it reads", () => {
  test("gives no result, whichever step the cancellation came with", async () => {
    const cancelledWith = async (standIn: (cancel: () => void) => StandIn): Promise<unknown> => {
      const controller = new AbortController()
      return place
        .verify(
          {},
          { signal: controller.signal },
          undefined,
          standIn(() => controller.abort()),
        )
        .catch((error: unknown) => error)
    }
    const steps: Record<string, (cancel: () => void) => StandIn> = {
      "the record is opened": (cancel) => onceOpened("record.json", cancel),
      "a file is opened": (cancel) => onceOpened(STILLS[1]!, cancel),
      "the folder is listed": (cancel) => (folder) => ({
        entries() {
          cancel()
          return folder.entries()
        },
      }),
      // Everything was compared by then, and the result was whole.
      "the folder is let go of": (cancel) => (folder) => ({
        close() {
          cancel()
          return folder.close()
        },
      }),
    }
    for (const [step, standIn] of Object.entries(steps)) {
      expect([step, isAbortError(await cancelledWith(standIn))]).toEqual([step, true])
    }
  })
})

describe("a folder that is found to be another one while a call reads it", () => {
  const stale = (): ToolError =>
    new ToolError("stale", "The folder changed under its name while the call was reading it.")

  test("fails the call, whichever part was reading it, and gives no part of a result", async () => {
    const parts: Record<string, StandIn> = {
      "the record": () => ({ open: () => Promise.reject(stale()) }),
      "a file": (folder) => ({ open: (name) => (name === STILLS[2] ? Promise.reject(stale()) : folder.open(name)) }),
      // A listing that ends so gave every name first: none of them is kept.
      "the listing": (folder) => ({
        async *entries() {
          yield* folder.entries()
          throw stale()
        },
      }),
    }
    for (const [part, standIn] of Object.entries(parts)) {
      const error = await place.verify({}, {}, undefined, standIn).catch((e: unknown) => e)
      expect([part, error]).toEqual([part, expect.objectContaining({ code: "stale" })])
    }
  })

  test("says of a folder that could not be listed that this part failed, and compares its files all the same", async () => {
    writeFileSync(still(0), sha256("other bytes").slice(0, 27))
    const result = await place.verify({}, {}, undefined, () => ({
      async *entries() {
        throw new ToolError("upstream_error", "The file could not be read.")
      },
    }))
    expect(result).toMatchObject({ file_count: 3, match_count: 2 })
    expect([result.unnamed_count, result.unnamed]).toEqual([undefined, undefined])
    expect(result.failed).toEqual([{ what: "unnamed", reason: "unread", detail: "The folder could not be listed." }])
  })
})
