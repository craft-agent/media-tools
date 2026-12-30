import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test"
import { spawn, spawnSync } from "node:child_process"
import { once } from "node:events"
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import * as system from "node:fs/promises"
import { tmpdir } from "node:os"
import { basename, dirname, join } from "node:path"
import { isAbortError } from "./errors"
import { abortError } from "./exec"
import { failure } from "./output/output.testing"
import { withScratch, type Scratch } from "./scratch"

/** The temporary directory a test names for a call. */
let temporary: string

beforeEach(() => {
  temporary = realpathSync(mkdtempSync(join(tmpdir(), "scratch-test-")))
})

afterEach(() => {
  mock.restore()
  rmSync(temporary, { recursive: true, force: true })
})

/** The context of a call whose environment names this as its temporary directory, or names none. */
const ctxOf = (named?: string) => ({
  runtime: { cli: "tools-cli", env: named === undefined ? {} : { TMPDIR: named } },
})

/** The permissions of a path, as a number of three octal digits. */
const modeOf = (path: string) => statSync(path).mode & 0o777

/** The bytes a test puts into a scratch. */
const BYTES = Uint8Array.from([1, 2, 3, 4, 5])

describe("the scratch of a call", () => {
  test("is a private directory under the temporary directory the call names, with its files private too", async () => {
    await withScratch(ctxOf(temporary), async (scratch) => {
      const file = await scratch.put(BYTES)
      const dir = dirname(file.path)
      expect(dirname(dir)).toBe(temporary)
      expect(basename(dir)).toStartWith("scratch-")
      expect(modeOf(dir)).toBe(0o700)
      expect(modeOf(file.path)).toBe(0o600)
      expect([...readFileSync(file.path)]).toEqual([1, 2, 3, 4, 5])
      expect(file.size).toBe(5)
      expect(file.info.size).toBe(5n)
    })
  })

  test("holds each put as a file of its own", async () => {
    await withScratch(ctxOf(temporary), async (scratch) => {
      const [first, second] = await Promise.all([scratch.put(BYTES), scratch.put(Uint8Array.from([9]))])
      expect(first.path).not.toBe(second.path)
      expect([...readFileSync(first.path)]).toEqual([1, 2, 3, 4, 5])
      expect([...readFileSync(second.path)]).toEqual([9])
      expect(readdirSync(dirname(first.path))).toHaveLength(2)
    })
  })

  test("opens a file again from its start, whatever was read of it", async () => {
    await withScratch(ctxOf(temporary), async (scratch) => {
      const file = await scratch.put(BYTES)
      const read = new Uint8Array(3)
      await file.handle.read(read, 0, 3, null)
      const again = await file.reopen()
      const all = await again.readFile()
      expect([...all]).toEqual([1, 2, 3, 4, 5])
    })
  })

  test("is gone, with its files closed, once it was used", async () => {
    let kept: string | undefined
    let file: Awaited<ReturnType<Scratch["put"]>> | undefined
    const made = await withScratch(ctxOf(temporary), async (scratch) => {
      file = await scratch.put(BYTES)
      kept = file.path
      return "made"
    })
    expect(made).toBe("made")
    expect(existsSync(dirname(kept!))).toBe(false)
    expect(readdirSync(temporary)).toEqual([])
    expect(await failure(file!.handle.stat())).toBeInstanceOf(Error)
    expect(await failure(file!.reopen())).toMatchObject({ code: "internal_error" })
  })

  test("is gone where its use threw", async () => {
    const thrown = new Error("The use failed.")
    const use = async (scratch: Scratch) => {
      await scratch.put(BYTES)
      throw thrown
    }
    expect(await failure(withScratch(ctxOf(temporary), use))).toBe(thrown)
    expect(readdirSync(temporary)).toEqual([])
  })

  test("is gone where its use threw a cancellation", async () => {
    const use = async (scratch: Scratch) => {
      await scratch.put(BYTES)
      throw abortError(AbortSignal.abort())
    }
    expect(isAbortError(await failure(withScratch(ctxOf(temporary), use)))).toBe(true)
    expect(readdirSync(temporary)).toEqual([])
  })

  test("takes no file once it has ended", async () => {
    const scratch = await withScratch(ctxOf(temporary), async (one) => one)
    expect(await failure(scratch.put(BYTES))).toMatchObject({ code: "internal_error" })
    expect(readdirSync(temporary)).toEqual([])
  })

  test.each<[said: string, named: string | undefined]>([
    ["no temporary directory", undefined],
    ["a relative one", "relative"],
  ])("lies under /tmp where the environment names %s", async (_, named) => {
    await withScratch(ctxOf(named), async (scratch) => {
      const file = await scratch.put(BYTES)
      expect(dirname(dirname(file.path))).toBe(realpathSync("/tmp"))
    })
  })

  test("is refused and removed where its mode cannot be set", async () => {
    const stopped = Object.assign(new Error("The mode was not set."), { code: "EPERM" })
    const spied = spyOn(system, "chmod").mockRejectedValueOnce(stopped)
    let used = false
    const error = await failure(withScratch(ctxOf(temporary), async () => (used = true)))
    expect(spied).toHaveBeenCalledTimes(1)
    expect(error).toMatchObject({ code: "upstream_error", details: { system: "EPERM" } })
    expect(used).toBe(false)
    expect(readdirSync(temporary)).toEqual([])
  })

  test("is refused, with the system's word, where the temporary directory is not there", async () => {
    const absent = join(temporary, "absent")
    expect(await failure(withScratch(ctxOf(absent), async () => undefined))).toMatchObject({
      code: "upstream_error",
      details: { system: "ENOENT" },
    })
  })
})

/**
 * A program that does `before`, makes a scratch under the directory it is given, puts a file into it and does
 * `inside`, a line that sees the file as `file` and its directory as `dir`.
 */
const scratching = (inside: string, before = "") => `
import { readFileSync, statSync, writeSync } from "node:fs"
import { dirname } from "node:path"
import { withScratch } from ${JSON.stringify(new URL("./scratch.ts", import.meta.url).href)}

${before}
const ctx = { runtime: { cli: "tools-cli", env: { TMPDIR: process.argv[2] } } }
await withScratch(ctx, async (scratch) => {
  const file = await scratch.put(Uint8Array.from([${BYTES.join()}]))
  const dir = dirname(file.path)
  ${inside}
})
`

/** Writes a program beside the temporary directory's own entries, and gives the arguments that run it. */
function program(source: string): string[] {
  const script = join(temporary, "program.mjs")
  writeFileSync(script, source)
  return [script, temporary]
}

/** The directories of scratches that are left under the temporary directory. */
const left = () => readdirSync(temporary).filter((name) => name.startsWith("scratch-"))

/** How long a program of a test may run, in milliseconds. */
const PROGRAM_MS = 10_000

describe("the scratch of a process that ends while its call runs", () => {
  test("is removed where the process exits", () => {
    const run = spawnSync(process.execPath, program(scratching("writeSync(1, dir); process.exit(3)")), {
      encoding: "utf8",
      timeout: PROGRAM_MS,
    })
    expect([run.status, run.stderr]).toEqual([3, ""])
    expect(dirname(run.stdout)).toBe(temporary)
    expect(left()).toEqual([])
  })

  test("is removed where the process exits from the listener of a signal", async () => {
    const source = scratching(
      `writeSync(1, dir); await new Promise((resolve) => setTimeout(resolve, ${PROGRAM_MS}))`,
      'process.once("SIGTERM", () => process.exit(143))',
    )
    const child = spawn(process.execPath, program(source), { stdio: ["ignore", "pipe", "inherit"] })
    const ended = once(child, "exit")
    const [printed] = await once(child.stdout, "data")
    expect(existsSync(String(printed))).toBe(true)
    child.kill("SIGTERM")
    expect(await ended).toEqual([143, null])
    expect(left()).toEqual([])
  })
})

describe("the scratch of a process whose mask takes its owner's reading", () => {
  test("is private to its owner all the same, and its file is read", () => {
    const said =
      "writeSync(1, JSON.stringify({ dir: statSync(dir).mode & 0o777, file: statSync(file.path).mode & 0o777, read: [...readFileSync(file.path)] }))"
    const run = spawnSync(process.execPath, program(scratching(said, "process.umask(0o477)")), {
      encoding: "utf8",
      timeout: PROGRAM_MS,
    })
    expect([run.status, run.stderr]).toEqual([0, ""])
    expect(JSON.parse(run.stdout)).toEqual({ dir: 0o700, file: 0o600, read: [1, 2, 3, 4, 5] })
    expect(left()).toEqual([])
  })
})
