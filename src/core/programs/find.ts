import { constants } from "node:fs"
import { access, realpath, stat } from "node:fs/promises"
import { basename, delimiter, isAbsolute, join } from "node:path"
import { ToolError } from "../errors"
import type { ToolContext } from "../tool"
import { leadsOutside } from "./links"
import { PROGRAM_SETTINGS, type ProgramName } from "./names"

/** The parts of a call's context the lookup reads. */
export type LookupContext = Pick<ToolContext, "cwd" | "options" | "runtime">

/** A program that can be started. */
export type FoundProgram = {
  name: ProgramName
  /** Where it was found: the path its setting names, or its name in a searched directory of `PATH`. */
  path: string
  /**
   * The file that is started. For a program found in a directory of `PATH` it is the file the path's links lead
   * to, so no link is followed again when it starts: a link could by then name another file. A program a setting
   * names is started as the person named it.
   */
  file: string
  /** Where the path came from. */
  from: "setting" | "path"
}

/**
 * The name a program is told it was started under, when the file that is started is not the path it was found
 * under: the name it was found by, as a shell would give it. A launcher that serves several programs decides which
 * one it is from that name, and would not know it from the file its link leads to.
 */
export function toldName(program: FoundProgram): string | undefined {
  return program.file === program.path ? undefined : basename(program.path)
}

/** A program that cannot be started, and where it was looked for. */
export type MissingProgram = {
  name: ProgramName
  /** `setting`: the setting names no program that can be run. `path`: no searched directory of `PATH` holds one. */
  missing: "setting" | "path"
}

export type ProgramLookup = FoundProgram | MissingProgram

/**
 * What a lookup in `PATH` goes by, worked out once for a call: the real path of the working directory, undefined
 * when it cannot be resolved, and the directories that are searched, each by its real path.
 */
export type Search = { cwd: string | undefined; directories: readonly string[] }

/** The real path of `path`; undefined when it cannot be resolved. */
async function resolved(path: string): Promise<string | undefined> {
  try {
    return await realpath(path)
  } catch {
    return undefined
  }
}

/** Whether `file` is a plain file the user may execute. */
async function isProgram(file: string): Promise<boolean> {
  try {
    if (!(await stat(file)).isFile()) return false
    await access(file, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/**
 * Whether the real path `dir` can be an entry of a program's `PATH`: a directory, and one whose name holds no
 * separator of the list, which would make one entry read as two.
 */
async function isSearchable(dir: string): Promise<boolean> {
  if (dir.includes(delimiter)) return false
  try {
    return (await stat(dir)).isDirectory()
  } catch {
    return false
  }
}

/**
 * The directories of `PATH` a program is looked for in, in order and each once: those that are absolute, exist,
 * and lead outside the working directory with no link of that directory on the way. A program in the tree a call
 * works on is that tree's, not the person's, and a relative directory would be read against that tree. Where the
 * working directory cannot be resolved, nothing can be told to be outside it, so nothing is searched.
 */
export async function planSearch(ctx: LookupContext): Promise<Search> {
  const cwd = await resolved(ctx.cwd)
  const directories: string[] = []
  if (cwd === undefined) return { cwd, directories }
  for (const listed of (ctx.runtime?.env.PATH ?? "").split(delimiter)) {
    if (listed === "" || !isAbsolute(listed)) continue
    const dir = await leadsOutside(listed, cwd)
    if (dir === undefined || directories.includes(dir) || !(await isSearchable(dir))) continue
    directories.push(dir)
  }
  return { cwd, directories }
}

/** The program a setting names, when the setting is set: an absolute path, as the entry points already require. */
function settingOf(name: ProgramName, ctx: LookupContext): string | undefined {
  const setting = PROGRAM_SETTINGS[name]
  const value = ctx.options?.[setting]
  if (value === undefined) return undefined
  if (typeof value !== "string" || !isAbsolute(value)) {
    throw new ToolError("invalid_argument", `The ${setting} setting must be one absolute path.`, {
      details: { setting },
    })
  }
  return value
}

/**
 * Finds a program: at the path its setting names, or else in the searched directories of `PATH`, the first that
 * holds it. A setting that names no program that can be run is not made up for from `PATH`. A link in a searched
 * directory is followed to its file; one that ends in the working directory, or passes through a link of it, is
 * passed over. Nothing is run.
 *
 * `search` is what `planSearch` gave for the call; left out, it is worked out here.
 */
export async function findProgram(name: ProgramName, ctx: LookupContext, search?: Search): Promise<ProgramLookup> {
  const named = settingOf(name, ctx)
  if (named !== undefined) {
    return (await isProgram(named)) ? { name, path: named, file: named, from: "setting" } : { name, missing: "setting" }
  }
  const { cwd, directories } = search ?? (await planSearch(ctx))
  if (cwd === undefined) return { name, missing: "path" }
  for (const dir of directories) {
    const path = join(dir, name)
    const file = await leadsOutside(path, cwd)
    if (file === undefined || !(await isProgram(file))) continue
    return { name, path, file, from: "path" }
  }
  return { name, missing: "path" }
}
