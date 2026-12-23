import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { folderFromHeld, reachFolder, type Entry, type OpenedEntry, type ReachedFolder } from "./reach-folder"
import { placeOf, type ReadableContext } from "./readable"

let root: string
let work: string
let elsewhere: string
let reached: ReachedFolder[]

beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), "reach-folder-")))
  work = join(root, "work")
  elsewhere = join(root, "elsewhere")
  for (const dir of [join(work, "made", "inner"), join(elsewhere, "inner")]) mkdirSync(dir, { recursive: true })
  for (const name of ["a.png", "b.png"]) writeFileSync(join(work, "made", name), `inside ${name}`)
  writeFileSync(join(elsewhere, "a.png"), "outside")
  reached = []
})

afterEach(async () => {
  await Promise.all(reached.map((folder) => folder.close().catch(() => undefined)))
  rmSync(root, { recursive: true, force: true })
})

const ctx = (more: Partial<ReadableContext> = {}): ReadableContext => ({ cwd: work, ...more })

/** The folder at `path` below the working directory once it is reached. */
async function folder(path: string, context = ctx()): Promise<ReachedFolder> {
  const one = await reachFolder(await placeOf(join(work, ...path.split("/").filter(Boolean)), context))
  reached.push(one)
  return one
}
/** What reaching the folder at `path` is refused with. */
const refusal = (path: string, context = ctx()): Promise<unknown> => folder(path, context).catch((e: unknown) => e)
/** The names a folder holds with what each holds, sorted by name. */
async function entriesOf(one: ReachedFolder): Promise<Entry[]> {
  const entries: Entry[] = []
  for await (const entry of one.entries()) entries.push(entry)
  return entries.sort((a, b) => (a.name < b.name ? -1 : 1))
}
/** What a name of a folder gave: the text of a file, which is closed again, or what the name holds instead. */
async function read(one: ReachedFolder, name: string): Promise<string | OpenedEntry["kind"]> {
  const entry = await one.open(name)
  if (entry.kind !== "file") return entry.kind
  try {
    return await entry.handle.readFile("utf8")
  } finally {
    await entry.handle.close()
  }
}

/** How many files the process holds open, by the names the system keeps for them. */
const held = (): number => readdirSync("/dev/fd").length
/** The names a listing gives from where it is to its end, and what it ends with where it fails. */
async function restOf(listing: AsyncIterator<Entry>): Promise<{ names: string[]; error?: unknown }> {
  const names: string[] = []
  try {
    for (let step = await listing.next(); !step.done; step = await listing.next()) names.push(step.value.name)
    return { names }
  } catch (error) {
    return { names, error }
  }
}

/** Puts into `made` a link to a file, one to a directory, one to nothing, and a pipe. */
function addLinksAndPipe(made: string): void {
  symlinkSync(join(elsewhere, "a.png"), join(made, "to-file"))
  symlinkSync(elsewhere, join(made, "to-dir"))
  symlinkSync(join(root, "nothing"), join(made, "to-nothing"))
  execFileSync("mkfifo", [join(made, "pipe")])
}

/** Whether the tests run as an account that reads what its permissions deny, which nothing here can then deny. */
const READS_ALL = process.getuid?.() === 0

const THROUGH_A_LINK = {
  code: "invalid_argument",
  message:
    "The folder is a link, or a name on the way to it is one, and nothing is read through a link. Name the folder by where the link leads.",
}
const KEPT = {
  code: "forbidden",
  message: "The directory is one the tools keep their own files in, or inside one. Name another directory.",
}

describe("a folder reached by names alone", () => {
  test("is the root of its place, or one below it, by its real path and by what it is", async () => {
    expect((await folder("")).path).toBe(work)
    const made = await folder("made")
    expect(made.path).toBe(join(work, "made"))
    expect(made.info.isDirectory()).toBe(true)
    expect((await folder("made/inner")).path).toBe(join(work, "made", "inner"))
  })

  test("gives each name it holds with what the name holds, a link told as one whatever it leads to", async () => {
    const made = join(work, "made")
    addLinksAndPipe(made)
    writeFileSync(join(made, ".hidden"), "")
    expect(await entriesOf(await folder("made"))).toEqual([
      { name: ".hidden", kind: "file" },
      { name: "a.png", kind: "file" },
      { name: "b.png", kind: "file" },
      { name: "inner", kind: "directory" },
      { name: "pipe", kind: "other" },
      { name: "to-dir", kind: "link" },
      { name: "to-file", kind: "link" },
      { name: "to-nothing", kind: "link" },
    ])
    expect(await entriesOf(await folder("made/inner"))).toEqual([])
  })

  test("opens a plain file of it, and tells what else a name holds without reading it", async () => {
    addLinksAndPipe(join(work, "made"))
    const one = await folder("made")
    expect(await read(one, "a.png")).toBe("inside a.png")
    expect(await read(one, "inner")).toBe("directory")
    for (const link of ["to-file", "to-dir", "to-nothing"])
      expect([link, await read(one, link)]).toEqual([link, "link"])
    // A pipe nobody writes to is told without waiting for a writer: a read that waited would never end.
    expect(await read(one, "pipe")).toBe("other")
    expect(await read(one, "absent")).toBe("absent")
  })

  test.skipIf(READS_ALL)(
    "tells what a name holds also where it may not be read, and opens nothing that is seen to be no plain file",
    async () => {
      const made = join(work, "made")
      mkdirSync(join(made, "shut"))
      writeFileSync(join(made, "sealed.png"), "sealed")
      chmodSync(join(made, "shut"), 0o000)
      chmodSync(join(made, "sealed.png"), 0o000)
      try {
        const one = await folder("made")
        // A directory nobody may read is still a directory, and a file nobody may read is one that is not read.
        expect(await read(one, "shut")).toBe("directory")
        expect(await read(one, "sealed.png")).toBe("unread")
      } finally {
        chmodSync(join(made, "shut"), 0o700)
        chmodSync(join(made, "sealed.png"), 0o600)
      }
    },
  )

  test("lets go of what it listed with where a listing is left before its end", async () => {
    for (const name of ["c.png", "d.png", "e.png"]) writeFileSync(join(work, "made", name), name)
    const one = await folder("made")
    const TIMES = 50
    const before = held()
    for (let times = 0; times < TIMES; times++) {
      for await (const entry of one.entries()) {
        expect(entry.name.length).toBeGreaterThan(0)
        break
      }
    }
    // A listing that kept what it listed with would hold one more open file each time it was left. The count
    // is the whole process's, so it may differ by what another part of it opened or let go of meanwhile.
    expect(held() - before).toBeLessThan(TIMES)
    expect((await entriesOf(one)).length).toBe(6)
  })

  test("opens one name of it, and nothing that is a path", async () => {
    const one = await folder("made")
    for (const name of ["", ".", "..", "inner/x", "../elsewhere/a.png", "a\u0000.png"]) {
      expect([name, await one.open(name).catch((e: unknown) => e)]).toEqual([
        name,
        expect.objectContaining({ code: "internal_error" }),
      ])
    }
  })
})

describe("a folder that is not reached", () => {
  test("is a link, or lies behind one, which is refused in the same words whatever it leads to", async () => {
    mkdirSync(join(elsewhere, "hollow"))
    const targets = [
      join(work, "made"),
      elsewhere,
      join(elsewhere, "hollow"),
      join(root, "nothing"),
      join(work, "to-4"),
    ]
    targets.forEach((target, index) => symlinkSync(target, join(work, `to-${index}`)))
    symlinkSync(join(work, "made"), join(work, "made", "inner", "below"))
    const paths = targets.flatMap((_, index) => [`to-${index}`, `to-${index}/inner`])
    for (const path of [...paths, "made/inner/below", "made/inner/below/inner"]) {
      expect([path, await refusal(path)]).toEqual([path, expect.objectContaining(THROUGH_A_LINK)])
    }
  })

  test("is not there, or lies under what is no directory", async () => {
    for (const path of ["absent", "made/absent", "absent/inner", "made/a.png/inner"]) {
      expect([path, await refusal(path)]).toEqual([
        path,
        expect.objectContaining({ code: "not_found", message: "No folder is at the path." }),
      ])
    }
  })

  test("is a file, or something else that is no folder", async () => {
    execFileSync("mkfifo", [join(work, "made", "pipe")])
    for (const path of ["made/a.png", "made/pipe"]) {
      expect([path, await refusal(path)]).toEqual([
        path,
        expect.objectContaining({
          code: "invalid_argument",
          message: "The path is no folder: it is a file or something else.",
        }),
      ])
    }
  })

  test("is a directory the tools keep their own files in, or lies in one, there or not", async () => {
    const grants = { unattended: false, dir: join(work, "made", "inner"), key: undefined }
    for (const context of [ctx({ ownDir: join(work, "made") }), ctx({ grants })]) {
      for (const path of ["made/inner", "made/inner/absent"]) {
        expect([path, await refusal(path, context)]).toEqual([path, expect.objectContaining(KEPT)])
      }
      expect((await folder("", context)).path).toBe(work)
    }
  })
})

describe("a folder that came to be another one while it was read", () => {
  test.if(process.platform === "darwin")(
    "on macOS, fails the listing and the open as stale, and gives nothing of what took its name",
    async () => {
      const one = await folder("made")
      /** A listing from its start: what it fails with, and the names it gave before it failed. */
      const listing = () => restOf(one.entries()[Symbol.asyncIterator]())
      const STALE = { error: expect.objectContaining({ code: "stale" }), names: [] }
      renameSync(join(work, "made"), join(work, "aside"))
      // Nothing has the name: the folder is gone from it, which is told before anything is listed.
      expect(await listing()).toEqual(STALE)
      expect(await one.open("a.png").catch((e: unknown) => e)).toMatchObject({ code: "stale" })
      // Another folder takes the name, and then a link to one a call may not read.
      mkdirSync(join(work, "made"))
      writeFileSync(join(work, "made", "a.png"), "another's")
      expect(await listing()).toEqual(STALE)
      expect(await one.open("a.png").catch((e: unknown) => e)).toMatchObject({ code: "stale" })
      rmSync(join(work, "made"), { recursive: true })
      symlinkSync(elsewhere, join(work, "made"))
      expect(await listing()).toEqual(STALE)
      expect(await one.open("a.png").catch((e: unknown) => e)).toMatchObject({ code: "stale" })
    },
  )

  test.if(process.platform === "darwin")(
    "on macOS, fails a listing as stale where the folder left its name while it was listed, however it ends",
    async () => {
      const one = await folder("made")
      /** A listing that gave its first name, with the folder gone from its name since. */
      const begun = async (): Promise<AsyncIterator<Entry>> => {
        const listing = one.entries()[Symbol.asyncIterator]()
        expect((await listing.next()).done).toBe(false)
        renameSync(join(work, "made"), join(work, "aside"))
        return listing
      }
      // Read to its end: the names that follow are still the folder's, and the listing does not end as whole.
      const drained = await restOf(await begun())
      expect(drained).toEqual({ names: expect.any(Array), error: expect.objectContaining({ code: "stale" }) })
      expect(drained.names).toHaveLength(2)
      renameSync(join(work, "aside"), join(work, "made"))
      // Left after its first name: whoever leaves it is told all the same.
      const left = await begun()
      expect(await left.return!().catch((e: unknown) => e)).toMatchObject({ code: "stale" })
      renameSync(join(work, "aside"), join(work, "made"))
      expect((await entriesOf(one)).map((entry) => entry.name)).toEqual(["a.png", "b.png", "inner"])
    },
  )

  test.if(process.platform === "linux")(
    "on Linux, is read as the folder that was reached, wherever its name has come to lead",
    async () => {
      const one = await folder("made")
      const listing = one.entries()[Symbol.asyncIterator]()
      const first = await listing.next()
      renameSync(join(work, "made"), join(work, "aside"))
      symlinkSync(elsewhere, join(work, "made"))
      // A listing that was begun goes on in the folder it was begun in, and so does one begun afterwards.
      const names = [first.done ? "" : first.value.name, ...(await restOf(listing)).names]
      expect(names.sort()).toEqual(["a.png", "b.png", "inner"])
      expect((await entriesOf(one)).map((entry) => entry.name)).toEqual(["a.png", "b.png", "inner"])
      expect(await read(one, "a.png")).toBe("inside a.png")
    },
  )
})

describe.skipIf(process.platform !== "linux")("a Linux that keeps no names for the files a process holds", () => {
  test("reaches no folder, and says so", async () => {
    const error = await folderFromHeld(await placeOf(join(work, "made"), ctx()), join(root, "nowhere")).catch(
      (e: unknown) => e,
    )
    expect(error).toMatchObject({ code: "upstream_error" })
  })
})
