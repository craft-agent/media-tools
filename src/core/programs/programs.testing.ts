import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import type { ToolContext, ToolOptions } from "../tool"

/** Where a test runs: a working directory and, outside it, a directory of programs. `remove` deletes both. */
export type Place = { root: string; cwd: string; bin: string; remove(): void }

export function makePlace(): Place {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "programs-")))
  const cwd = join(root, "work")
  const bin = join(root, "bin")
  mkdirSync(cwd)
  mkdirSync(bin)
  return { root, cwd, bin, remove: () => rmSync(root, { recursive: true, force: true }) }
}

/**
 * Writes an executable shell script named `name` into `dir`, and gives its path. A program is started with the
 * directories its lookup searched as its `PATH`, so a script names what it runs by an absolute path (`/bin/cat`).
 */
export function fakeProgram(dir: string, name: string, body = "exit 0"): string {
  const path = join(dir, name)
  writeFileSync(path, `#!/bin/sh\n${body}\n`)
  chmodSync(path, 0o755)
  return path
}

/** The context of a call in `place` whose `PATH` lists `directories`: the place's programs unless others are given. */
export function contextOf(place: Place, directories: string[] = [place.bin], options: ToolOptions = {}): ToolContext {
  return {
    cwd: place.cwd,
    options,
    runtime: { cli: "tools-cli", env: { PATH: directories.join(delimiter), HOME: place.root } },
  }
}
