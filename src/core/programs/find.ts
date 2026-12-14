import { constants } from "node:fs"
import { access, realpath, stat } from "node:fs/promises"
import { delimiter, isAbsolute, join } from "node:path"
import { ToolError } from "../errors"
import { isInside } from "../paths"
import type { ToolContext } from "../tool"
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
 * The directories of `PATH` a program is looked for in, in order and each once: those that are absolute, exist,
 * and are not inside the working directory by real path. A program in the tree a call works on is that tree's,
 * not the person's, and a relative directory would be read against that tree. Where the working directory cannot
 * be resolved, nothing can be told to be outside it, so nothing is searched.
 */
export async function planSearch(ctx: LookupContext): Promise<Search> {
  const cwd = await resolved(ctx.cwd)
  const directories: string[] = []
  if (cwd === undefined) return { cwd, directories }
  for (const listed of (ctx.runtime?.env.PATH ?? "").split(delimiter)) {
    if (listed === "" || !isAbsolute(listed)) continue
    const dir = await resolved(listed)
    if (dir === undefined || isInside(dir, cwd) || directories.includes(dir)) continue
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
 * directory is followed to its file, and a file inside the working directory is passed over. Nothing is run.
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
    const file = await resolved(path)
    if (file === undefined || isInside(file, cwd) || !(await isProgram(file))) continue
    return { name, path, file, from: "path" }
  }
  return { name, missing: "path" }
}
