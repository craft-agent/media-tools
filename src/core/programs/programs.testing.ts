import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import { fileURLToPath } from "node:url"
import type { ToolContext, ToolOptions } from "../tool"
import type { ListedProgram } from "./needs"

/**
 * What a real build printed, from `fixtures/<build>/<file>.txt`. Each file is the output of the build's version or
 * listing command, shortened to the lines above the entries and the entries the tests name; `options.txt` is the
 * long help, shortened the same way. The builds are those of Ubuntu 22.04 (FFmpeg 4.4.2), Debian 13 (7.1.6),
 * Ubuntu 26.04 (8.0.1), Homebrew (8.1.2) and Alpine edge (9.1).
 */
export function printed(build: string, file: string): string {
  return readFileSync(new URL(`./fixtures/${build}/${file}.txt`, import.meta.url), "utf8")
}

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

/**
 * A fake of ffmpeg or ffprobe in `dir` that answers the version, the listing commands and the long help with
 * what `build` printed (see `printed`), and adds the arguments of each run to `<dir>/<name>.runs`. Run with
 * anything else it does `otherwise`, a line of shell, or fails as a build does on an option it does not know.
 */
export function fakeBuild(dir: string, name: ListedProgram, build: string, otherwise?: string): string {
  const fixtures = fileURLToPath(new URL(`./fixtures/${build}/`, import.meta.url))
  return fakeProgram(
    dir,
    name,
    [
      `echo "$*" >> "${join(dir, `${name}.runs`)}"`,
      'case "$2" in',
      `  -version) /bin/cat "${fixtures}${name}-version.txt" ;;`,
      `  -protocols|-demuxers|-muxers|-decoders|-encoders|-filters|-codecs) /bin/cat "${fixtures}\${2#-}.txt" ;;`,
      `  -h) /bin/cat "${fixtures}options.txt" ;;`,
      `  *) ${otherwise ?? "echo \"Unrecognized option '$2'.\" >&2; exit 1"} ;;`,
      "esac",
    ].join("\n"),
  )
}

/** The arguments of each run a fake build recorded, oldest first; none when it never ran. */
export function runsOf(dir: string, name: string): string[] {
  const log = join(dir, `${name}.runs`)
  return existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []
}

/** The context of a call in `place` whose `PATH` lists `directories`: the place's programs unless others are given. */
export function contextOf(place: Place, directories: string[] = [place.bin], options: ToolOptions = {}): ToolContext {
  return {
    cwd: place.cwd,
    options,
    runtime: { cli: "tools-cli", env: { PATH: directories.join(delimiter), HOME: place.root } },
  }
}
