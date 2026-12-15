import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import {
  chmodSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { openFromHeld, reachFile } from "./reach"
import { placeOf, type ReadableContext } from "./readable"

let root: string
let work: string
let elsewhere: string

beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), "reach-")))
  work = join(root, "work")
  elsewhere = join(root, "elsewhere")
  for (const dir of [join(work, "sub", "deeper"), join(elsewhere, "deeper")]) mkdirSync(dir, { recursive: true })
  for (const dir of ["", "sub", join("sub", "deeper")]) writeFileSync(join(work, dir, "letters"), "inside")
  for (const dir of ["", "deeper"]) writeFileSync(join(elsewhere, dir, "letters"), "outside")
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const ctx = (more: Partial<ReadableContext> = {}): ReadableContext => ({ cwd: work, ...more })

/** What the file at `path` below the working directory holds once it is reached, or the refusal. */
async function reached(path: string, context = ctx()): Promise<unknown> {
  const names = path.split("/")
  try {
    const place = await placeOf(join(work, ...names.slice(0, -1)), context)
    const { handle } = await reachFile(place, names.at(-1)!)
    try {
      return await handle.readFile("utf8")
    } finally {
      await handle.close()
    }
  } catch (error) {
    return error
  }
}

const NOT_PLAIN = {
  code: "invalid_argument",
  message:
    "The path is no plain file (it is a link, a directory or something else), and a file is never read through a link.",
}
const THROUGH_A_LINK = {
  code: "invalid_argument",
  message:
    "A name on the way to the file is a link, and a file is never read through a link. Name the file by where the link leads.",
}
const KEPT = {
  code: "forbidden",
  message: "The directory is one the tools keep their own files in, or inside one. Name another directory.",
}

describe("a file reached by names alone", () => {
  test("is opened in the root of its place and below it", async () => {
    for (const path of ["letters", "sub/letters", "sub/deeper/letters"]) expect(await reached(path)).toBe("inside")
  })

  test("is one under a second name, wherever its first name is", async () => {
    linkSync(join(elsewhere, "letters"), join(work, "sub", "second-name"))
    expect(await reached("sub/second-name")).toBe("outside")
  })

  test("is opened in a directory that may be searched and not read", async () => {
    chmodSync(join(work, "sub"), 0o311)
    try {
      for (const path of ["sub/letters", "sub/deeper/letters"]) expect(await reached(path)).toBe("inside")
    } finally {
      chmodSync(join(work, "sub"), 0o755)
    }
  })
})

describe("a file that is not reached", () => {
  test("is a link, whatever it leads to", async () => {
    for (const [name, target] of [
      ["to-letters", join(work, "letters")],
      ["to-outside", join(elsewhere, "letters")],
      ["to-nothing", join(root, "nothing")],
    ] as const) {
      symlinkSync(target, join(work, "sub", name))
      expect(await reached(`sub/${name}`)).toMatchObject(NOT_PLAIN)
    }
  })

  test("lies behind a link, which is refused in the same words whatever it leads to", async () => {
    // A link to a directory a call may read, to one it may not with the file and without it, to nothing, to itself.
    mkdirSync(join(elsewhere, "hollow", "deeper"), { recursive: true })
    const targets = [
      join(work, "sub"),
      elsewhere,
      join(elsewhere, "hollow"),
      join(root, "nothing"),
      join(work, "link-4"),
    ]
    targets.forEach((target, index) => symlinkSync(target, join(work, `link-${index}`)))
    // And a link further down the way.
    symlinkSync(join(work, "sub"), join(work, "sub", "deeper", "below"))
    const paths = targets.flatMap((_, index) => [`link-${index}/letters`, `link-${index}/deeper/letters`])
    for (const path of [...paths, "sub/deeper/below/letters"]) {
      expect(await reached(path)).toMatchObject(THROUGH_A_LINK)
    }
  })

  test("is a directory, or a pipe nobody writes to, which is refused without waiting for a writer", async () => {
    execFileSync("mkfifo", [join(work, "sub", "pipe")])
    const started = Date.now()
    for (const path of ["sub", "sub/deeper", "sub/pipe"]) expect(await reached(path)).toMatchObject(NOT_PLAIN)
    expect(Date.now() - started).toBeLessThan(5000)
  })

  test("is not there: in a directory that is, in one that is not, or under a file", async () => {
    for (const path of ["absent", "sub/absent", "absent/letters", "absent/deeper/letters", "letters/under-a-file"]) {
      expect(await reached(path)).toMatchObject({ code: "not_found", message: "No file is at the path." })
    }
  })

  test("is in a directory the tools keep their own files in, under any name of it, there or not", async () => {
    const grants = { unattended: false, dir: join(work, "sub", "deeper"), key: undefined }
    for (const context of [ctx({ ownDir: join(work, "sub") }), ctx({ grants })]) {
      for (const path of ["sub/deeper/letters", "sub/deeper/absent"]) {
        expect(await reached(path, context)).toMatchObject(KEPT)
      }
      expect(await reached("letters", context)).toBe("inside")
    }
    // On a volume that folds case, another spelling is the same directory, and is told by what it is.
    if (existsSync(join(work, "SUB", "DEEPER"))) {
      expect(await reached("SUB/DEEPER/letters", ctx({ grants }))).toMatchObject(KEPT)
    }
  })
})

describe.skipIf(process.platform !== "linux")("a Linux that keeps no names for the files a process holds", () => {
  test("reads no file, and says so instead of taking a file that is there for one that is not", async () => {
    const nowhere = join(root, "nowhere")
    for (const [dir, name] of [
      [work, "letters"],
      [join(work, "sub", "deeper"), "letters"],
      [work, "absent"],
    ] as const) {
      const error = await openFromHeld(await placeOf(dir, ctx()), name, nowhere).catch((e: unknown) => e)
      expect(error).toMatchObject({ code: "upstream_error" })
    }
  })
})
