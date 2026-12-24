import { createHash } from "node:crypto"
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { WritingContext } from "./folder"

/** The time the calls of a test start at. */
export const AT = new Date("2026-12-16T10:15:00.789Z")

/** The name a call's folder takes from that time. */
export const STAMP = "20261216-101500"

/** What a call fails with where the tool that writes made the mistake. */
export const MISUSE = { code: "internal_error" }

/** Where a test writes: a home, the output directory in its Downloads, and a directory nothing may reach. */
export type WritingPlace = {
  root: string
  home: string
  /** The working directory of a call, where its sources lie. */
  work: string
  /** The output directory, which is not there until a call makes it. */
  out: string
  elsewhere: string
  /** The context of a call that writes here, with what a test sets otherwise. */
  ctx(more?: Partial<WritingContext>): WritingContext & { cwd: string }
  remove(): void
}

/** Makes a place to write in, under the system's temporary directory. */
export function makeWritingPlace(): WritingPlace {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "output-")))
  const home = join(root, "home")
  const out = join(home, "Downloads", "the-tools")
  const elsewhere = join(root, "elsewhere")
  const work = join(root, "work")
  for (const dir of [home, elsewhere, work]) mkdirSync(dir)
  return {
    root,
    home,
    work,
    out,
    elsewhere,
    ctx: (more = {}) => ({
      cwd: work,
      options: { output_dir: out },
      runtime: { cli: "tools-cli", env: { HOME: home }, version: "1.2.3" },
      ...more,
    }),
    remove: () => rmSync(root, { recursive: true, force: true }),
  }
}

/** The permissions of what a name holds, in octal. */
export function modeOf(path: string): string {
  return (lstatSync(path).mode & 0o7777).toString(8)
}

/** The names a directory holds, sorted. */
export function namesIn(dir: string): string[] {
  return readdirSync(dir).sort()
}

/** The bytes of a text. */
export function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

/** The SHA-256 of a text or of bytes, in lowercase hexadecimal. */
export function sha256(content: string | Uint8Array): string {
  return createHash("sha256").update(content).digest("hex")
}

/** Waits `ms` milliseconds, long enough for what nothing holds back to have happened. */
export function pause(ms = 20): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** Content that breaks after its first part, as an encoder can. */
export async function* broken(): AsyncIterable<Uint8Array> {
  yield bytes("a part")
  throw new Error("the content broke")
}

/** What a write that should fail failed with; a write that did not fail gives "written". */
export function failure(run: Promise<unknown>): Promise<unknown> {
  return run.then(
    () => "written",
    (error: unknown) => error,
  )
}

/** A failure of the system, as `node:fs` rejects with it. */
export function systemError(code: string): Error {
  return Object.assign(new Error(code), { code })
}
