import { lstat, realpath, stat } from "node:fs/promises"
import { basename, dirname, isAbsolute, resolve } from "node:path"
import { ToolError, isAbortError, isToolError } from "../errors"
import { homeOf } from "../home"
import { isInTree, type Tree } from "../paths"
import type { ToolContext } from "../tool"

/**
 * What qualifies as the output directory, the one directory tools write under: "Files" in `docs/conventions.md`.
 * It is judged by the real path of the part of it that exists, before anything is made in it.
 */

/** The name of the setting that names the output directory. */
export const OUTPUT_DIR_OPTION = "output_dir"

/** The parts of a call's context the judgement reads. */
export type OutputContext = Pick<ToolContext, "ownDir" | "options" | "grants" | "runtime">

/** Why a directory does not qualify, as a refusal's details name it. */
export type OutputRefusal = "kept" | "home" | "no_directory" | "unjudged"

/** A directory that may not be there yet: the nearest part of it that is, and the names still to be made below it. */
type Planned = {
  /** The part that exists, by its real path and by what it is. */
  existing: Tree
  /** The names that are not there yet, from the top; none once the directory is there. */
  missing: readonly string[]
}

/**
 * What a path can come to: a directory, there or still to be made; nothing, where the part that exists is no
 * directory; or nowhere, where a link on the way leads to nothing, since nothing is made through a link.
 */
type Plan = Planned | "no_directory" | "nowhere"

/** An output directory that qualifies. */
export type OutputDir = Planned & {
  /** The directory as the setting spells it. */
  given: string
}

/** The words of each refusal: what the setting names, and what a person does about it. */
const REFUSALS: Record<OutputRefusal, string> = {
  kept: "The output_dir setting names a directory the tools keep their own files in, one inside it, or one that holds it. A person sets it to another directory.",
  home: "The output_dir setting names the home directory or a directory that holds it, where a tool would have no folder of its own. A person sets it to a directory of its own.",
  no_directory:
    "The output_dir setting names a path that leads through what is no directory, or through a link that leads nowhere. A person sets it to a directory, or to where one can be made.",
  unjudged:
    "The output_dir setting could not be judged: its directory, a directory the tools keep their own files in or the home directory could not be looked at. A person sets it to another directory.",
}

/** The refusal of an output directory that does not qualify: it names the setting, and no path. */
export function outputRefusal(reason: OutputRefusal, cause?: unknown): ToolError {
  const details = { setting: OUTPUT_DIR_OPTION, reason }
  return new ToolError("forbidden", REFUSALS[reason], cause === undefined ? { details } : { cause, details })
}

/** The output directory a call's options name, as the setting spells it; none where they name no absolute path. */
export function outputDirOf(options: ToolContext["options"]): string | undefined {
  const value = options?.[OUTPUT_DIR_OPTION]
  return typeof value === "string" && isAbsolute(value) ? resolve(value) : undefined
}

/** Whether a name could not be resolved because nothing is there, or because what is above it is no directory. */
function isMissing(error: unknown): boolean {
  const code = error instanceof Error && "code" in error ? error.code : undefined
  return code === "ENOENT" || code === "ENOTDIR"
}

/** Whether a name is taken, by whatever: a link that leads nowhere is there, though it resolves to nothing. */
async function isTaken(path: string): Promise<boolean> {
  try {
    await lstat(path)
    return true
  } catch (error) {
    if (isMissing(error)) return false
    throw error
  }
}

/**
 * What `dir` can come to: the part of it that exists and the names below that part that do not. A link in the
 * part that exists is followed, so a directory is judged by where its path leads. Rejects where a part cannot be
 * looked at, or is not told to be what its real path names: what cannot be told is never taken for absent.
 */
async function planOf(dir: string): Promise<Plan> {
  const missing: string[] = []
  for (let at = dir; ; at = dirname(at)) {
    let path: string
    try {
      path = await realpath(at)
    } catch (error) {
      if (!isMissing(error) || dirname(at) === at) throw error
      if (await isTaken(at)) return "nowhere"
      missing.unshift(basename(at))
      continue
    }
    const info = await stat(path, { bigint: true })
    if (!info.isDirectory()) return "no_directory"
    const given = await stat(at, { bigint: true })
    if (given.dev !== info.dev || given.ino !== info.ino) throw new Error("A real path does not lead back.")
    return { existing: { path, device: info.dev, number: info.ino }, missing }
  }
}

/** Whether two trees are one directory. */
function same(a: Tree, b: Tree): boolean {
  return a.device === b.device && a.number === b.number
}

/**
 * A name as a volume that folds case and form takes it. Two names that are alike under it are taken for one: a
 * volume may make them one directory, and what was judged to lie apart must still lie apart once it is made.
 */
function folded(name: string): string {
  return name.normalize("NFD").toLowerCase()
}

/**
 * Whether `inner` is `outer` or lies in it, once both are made. A directory that is there holds what its real
 * path holds, under whatever name: each directory above the other's real path is compared by what it is. One
 * that is not there yet holds only what is to be made below the same part, under its own names. Another place a
 * volume is mounted at, which stands above no path as it is spelled, is not told to hold what the volume holds.
 */
async function liesIn(inner: Planned, outer: Planned): Promise<boolean> {
  if (outer.missing.length === 0) return isInTree(inner.existing.path, outer.existing)
  return (
    same(inner.existing, outer.existing) &&
    outer.missing.every((name, at) => {
      const other = inner.missing[at]
      return other !== undefined && folded(other) === folded(name)
    })
  )
}

/** A directory an output directory is held apart from. One that is no directory holds nothing, and lies nowhere. */
async function apartFrom(dir: string): Promise<Planned | undefined> {
  const plan = await planOf(resolve(dir))
  // A link that leads nowhere could come to lead anywhere, so what it would hold cannot be told.
  if (plan === "nowhere") throw new Error("A directory to be held apart is a link that leads nowhere.")
  return plan === "no_directory" ? undefined : plan
}

/**
 * Judges the output directory a call's options name, and gives it when it qualifies. It is not a directory the
 * tools keep their own files in, lies in none and holds none, and it is not the home directory or a directory
 * that holds it: a tool that wrote anywhere under a home would have no folder of its own to be held to. Nothing
 * is made, and a refusal names the setting and no path. Whatever cannot be looked at refuses the directory:
 * none qualifies by what could not be told.
 */
export async function judgeOutputDir(ctx: OutputContext): Promise<OutputDir> {
  const given = outputDirOf(ctx.options)
  if (given === undefined) {
    throw new ToolError("internal_error", "Writing a file requires the output directory, as an absolute path.")
  }
  try {
    const out = await planOf(given)
    if (out === "no_directory" || out === "nowhere") throw outputRefusal("no_directory")
    for (const dir of [ctx.ownDir, ctx.grants?.dir]) {
      const kept = dir === undefined ? undefined : await apartFrom(dir)
      if (kept !== undefined && ((await liesIn(out, kept)) || (await liesIn(kept, out)))) throw outputRefusal("kept")
    }
    const home = await apartFrom(homeOf(ctx.runtime?.env))
    if (home !== undefined && (await liesIn(home, out))) throw outputRefusal("home")
    return { given, ...out }
  } catch (error) {
    throw isToolError(error) || isAbortError(error) ? error : outputRefusal("unjudged", error)
  }
}
