import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import type { FileHandle } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { openJudged, reachJudged, type JudgedFile } from "./judged"
import type { ReadableContext } from "./readable"

let root: string
let work: string
let elsewhere: string
/** The files a test opened, closed after it. */
let opened: JudgedFile[]

beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), "judged-")))
  work = join(root, "work")
  elsewhere = join(root, "elsewhere")
  for (const dir of [join(work, "sub"), elsewhere]) mkdirSync(dir, { recursive: true })
  writeFileSync(join(work, "letters"), "ABCDEFGHIJ")
  writeFileSync(join(work, "sub", "letters"), "inside")
  writeFileSync(join(elsewhere, "letters"), "outside")
  opened = []
})

afterEach(async () => {
  for (const file of opened) await file.close()
  rmSync(root, { recursive: true, force: true })
})

const ctx = (more: Partial<ReadableContext> = {}): ReadableContext => ({ cwd: work, ...more })

async function judged(path: string, context = ctx()): Promise<JudgedFile> {
  const file = await openJudged(path, context)
  opened.push(file)
  return file
}
const refusal = async (path: string, context = ctx()) => judged(path, context).catch((e: unknown) => e)

/** The next `length` bytes of an open file from where its position stands, as text. */
async function next(handle: FileHandle, length: number): Promise<string> {
  const { buffer, bytesRead } = await handle.read(Buffer.alloc(length), 0, length, null)
  return buffer.subarray(0, bytesRead).toString()
}

describe("a file a call may read", () => {
  test("is opened by an absolute path and by one relative to the working directory", async () => {
    for (const path of [join(work, "letters"), "letters", "./sub/../letters"]) {
      const file = await judged(path)
      expect(file.path).toBe(join(work, "letters"))
      expect(file.size).toBe(10)
      // What the file was when it was opened is what a later look is held against.
      expect(file.info.size).toBe(10n)
      expect(file.info.ino).toBe(statSync(join(work, "letters"), { bigint: true }).ino)
      const { buffer } = await file.handle.read(Buffer.alloc(4), 0, 4, 3)
      expect(buffer.toString()).toBe("DEFG")
    }
    expect((await judged("sub/letters")).path).toBe(join(work, "sub", "letters"))
  })

  test("is opened in a directory the setting adds, also when the setting names it by a link", async () => {
    symlinkSync(elsewhere, join(root, "added"))
    for (const dir of [elsewhere, join(root, "added")]) {
      const file = await judged(join(dir, "letters"), ctx({ options: { input_dirs: [dir] } }))
      expect(file.path).toBe(join(elsewhere, "letters"))
    }
  })

  test("is named by a path spelled outside that a name out there leads in", async () => {
    symlinkSync(join(work, "sub"), join(elsewhere, "in"))
    expect((await judged(join(elsewhere, "in", "letters"))).path).toBe(join(work, "sub", "letters"))
  })
})

describe("a file a call may not read", () => {
  test("is a URL, which is refused before anything is looked at", async () => {
    for (const url of ["http://example.com/a.png", "file:///etc/hosts", "HTTPS://example.com/a", "s3://bucket/key"]) {
      // The working directory is not there, so anything that looked at it would fail another way.
      expect(await refusal(url, { cwd: join(root, "absent") })).toMatchObject({
        code: "invalid_argument",
        message: "A file is named by a path, never a URL.",
      })
    }
  })

  test("is outside the directories a call may read, whether or not it is there", async () => {
    for (const path of [join(elsewhere, "letters"), join(elsewhere, "absent"), "../elsewhere/letters"]) {
      expect(await refusal(path)).toMatchObject({ code: "forbidden" })
    }
  })

  test("lies behind a link, also one that a name outside leads to", async () => {
    symlinkSync(join(work, "sub"), join(work, "to-sub"))
    symlinkSync(join(work, "to-sub"), join(elsewhere, "to-a-link"))
    for (const path of ["to-sub/letters", join(elsewhere, "to-a-link", "letters")]) {
      expect(await refusal(path)).toMatchObject({ code: "invalid_argument" })
      expect(((await refusal(path)) as Error).message).toStartWith("A name on the way to the file is a link")
    }
  })

  test("is a path that names a directory by its last character, as the system has it for a file too", async () => {
    for (const path of ["sub/", "letters/", "/"]) {
      expect(await refusal(path)).toMatchObject({
        code: "invalid_argument",
        message: "The path names a directory, not a file.",
      })
    }
    expect(await refusal("let\0ters")).toMatchObject({ code: "invalid_argument" })
  })

  test("is named by a path longer than a path can be, and a path of many names is refused as any that is not there", async () => {
    expect(await refusal(`${"a/".repeat(2048)}x`)).toMatchObject({
      code: "invalid_argument",
      message: "The path is longer than a path can be.",
    })
    expect(await refusal(`${"a/".repeat(2000)}x`)).toMatchObject({ code: "not_found" })
  })
})

describe("another open of a judged file", () => {
  test("has a position of its own, which the first open and the next one do not share", async () => {
    const file = await judged("letters")
    const second = await file.reopen()
    expect(await next(second, 4)).toBe("ABCD")
    expect(await next(second, 2)).toBe("EF")
    expect(await next(file.handle, 3)).toBe("ABC")
    expect(await next(await file.reopen(), 5)).toBe("ABCDE")
  })

  test("is refused as stale once the name has come to another file, or to none", async () => {
    const file = await judged("letters")
    renameSync(join(work, "letters"), join(work, "moved"))
    const gone = await file.reopen().catch((e: unknown) => e)
    expect(gone).toMatchObject({
      code: "stale",
      message: "The file changed under its name while the call was reading it.",
    })
    writeFileSync(join(work, "letters"), "ABCDEFGHIJ")
    expect(await file.reopen().catch((e: unknown) => e)).toMatchObject({ code: "stale" })
    // The file that was judged is still the one the first open reads.
    expect(await next(file.handle, 2)).toBe("AB")
  })

  test("is refused as stale once a directory on the way has come to be a link", async () => {
    const file = await judged("sub/letters")
    renameSync(join(work, "sub"), join(work, "moved"))
    symlinkSync(elsewhere, join(work, "sub"))
    expect(await file.reopen().catch((e: unknown) => e)).toMatchObject({ code: "stale" })
    expect(await next(file.handle, 6)).toBe("inside")
  })

  test("is closed with the file, after which the file is not opened again", async () => {
    const file = await judged("letters")
    const second = await file.reopen()
    // An open that is under way when the file is closed is not given, and every close ends once all is closed.
    const late = file.reopen().catch((e: unknown) => e)
    await Promise.all([file.close(), file.close()])
    expect(await second.stat().catch(() => "closed")).toBe("closed")
    expect(await file.handle.stat().catch(() => "closed")).toBe("closed")
    expect(await late).toMatchObject({ code: "internal_error" })
    expect(await file.reopen().catch((e: unknown) => e)).toMatchObject({ code: "internal_error" })
    await file.close()
  })
})

describe("a folder a call may read", () => {
  /** The real path of the folder at `path` once it is reached, or the refusal. */
  const folder = async (path: string, context = ctx()): Promise<unknown> => {
    try {
      const reached = await reachJudged(path, context)
      await reached.close()
      return reached.path
    } catch (error) {
      return error
    }
  }

  test("is reached by an absolute path and by one relative to the working directory, however it ends", async () => {
    for (const path of [join(work, "sub"), "sub", "./sub/", "sub/../sub"])
      expect(await folder(path)).toBe(join(work, "sub"))
    // The working directory is a folder like any other.
    for (const path of [".", "", work]) expect([path, await folder(path)]).toEqual([path, work])
  })

  test("is reached in a directory the setting adds, and nowhere else", async () => {
    expect(await folder(elsewhere, ctx({ options: { input_dirs: [elsewhere] } }))).toBe(elsewhere)
    expect(await folder(elsewhere)).toMatchObject({ code: "forbidden", details: { setting: "input_dirs" } })
    expect(await folder("..")).toMatchObject({ code: "forbidden" })
  })

  test("is no URL, no path longer than a path can be and none with a character no name holds", async () => {
    expect(await folder("https://example.com/sub")).toMatchObject({
      code: "invalid_argument",
      message: "A folder is named by a path, never a URL.",
    })
    expect(await folder(`sub/${"n".repeat(5000)}`)).toMatchObject({ code: "invalid_argument" })
    expect(await folder("sub\u0000")).toMatchObject({ code: "invalid_argument" })
  })

  test("is no file, no link and nothing that is not there", async () => {
    symlinkSync(join(work, "sub"), join(work, "to-sub"))
    expect(await folder("letters")).toMatchObject({ code: "invalid_argument" })
    expect(await folder("to-sub")).toMatchObject({ code: "invalid_argument" })
    expect(await folder("absent")).toMatchObject({ code: "not_found", message: "No folder is at the path." })
  })
})
