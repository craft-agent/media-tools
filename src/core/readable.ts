import { lstat, readlink } from "node:fs/promises"
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from "node:path"
import { ToolError, isToolError } from "./errors"
import { judgeOutputDir, outputDirOf } from "./output/dir"
import { isInTree, isInside, treeOf, type Tree } from "./paths"
import type { ToolContext } from "./tool"

/** The name of the setting that adds directories a call may read. */
export const INPUT_DIRS_OPTION = "input_dirs"

/** The parts of a call's context the rule reads. */
export type ReadableContext = Pick<ToolContext, "cwd" | "ownDir" | "options" | "grants" | "runtime">

/** The most links that are followed outside the roots before a path is given up, as a system gives one up. */
const MAX_LINKS = 40

/**
 * A directory a call may read: as it was given, by its real path, and as what it is. Each is a person's to answer
 * for, with every directory on the way to it.
 */
type Root = { given: string; real: string; tree: Tree }

/**
 * Where a directory lies among those a call may read: the real path of the one that holds it, and the names that
 * lead from there to it. Nothing below the root has been looked at: whoever opens something there goes by these
 * names one at a time, follows no link, and passes no directory that is among `kept`.
 */
export type Place = {
  root: string
  names: readonly string[]
  /** The directories the tools keep their own files in, each told by what it is. */
  kept: readonly Tree[]
}

/** The path of what lies `names` below the root of a place. */
export function pathIn(place: Pick<Place, "root">, names: readonly string[]): string {
  if (names.length === 0) return place.root
  return `${place.root.endsWith(sep) ? place.root : place.root + sep}${names.join(sep)}`
}

/** The refusal of a directory outside the rule, which holds no path and says nothing of what is there. */
export function outside(): ToolError {
  return new ToolError(
    "forbidden",
    "The directory is outside those a call may read: the working directory, the output directory and the directories the input_dirs setting adds. A person adds it to that setting to allow it.",
    { details: { setting: INPUT_DIRS_OPTION } },
  )
}

/** The refusal of a directory the tools keep their own files in, or one inside it. */
export function keptRefusal(): ToolError {
  return new ToolError(
    "forbidden",
    "The directory is one the tools keep their own files in, or inside one. Name another directory.",
    { details: { setting: INPUT_DIRS_OPTION } },
  )
}

/** The directories the setting adds: its absolute entries when it is a list of strings, else none. */
function addedDirs(options: ToolContext["options"]): string[] {
  const value = options?.[INPUT_DIRS_OPTION]
  if (!Array.isArray(value)) return []
  return value.filter((entry): entry is string => typeof entry === "string" && isAbsolute(entry))
}

/**
 * The output directory as a directory a call may read: what one call wrote there is a source of the next. One
 * that is not there yet, or does not qualify as an output directory, holds nothing to read.
 */
async function outputRoot(ctx: ReadableContext): Promise<Root | undefined> {
  if (outputDirOf(ctx.options) === undefined) return undefined
  const judged = await judgeOutputDir(ctx).catch((error: unknown) => {
    if (isToolError(error) && error.code === "forbidden") return undefined
    throw error
  })
  if (judged === undefined || judged.missing.length > 0) return undefined
  return { given: judged.given, real: judged.existing.path, tree: judged.existing }
}

/** The directories a call may read, each resolved once; one that is no directory that can be resolved holds nothing. */
async function roots(ctx: ReadableContext): Promise<Root[]> {
  const found: Root[] = []
  for (const dir of [ctx.cwd, ...addedDirs(ctx.options)]) {
    const tree = await treeOf(dir)
    if (tree !== undefined) found.push({ given: resolve(dir), real: tree.path, tree })
  }
  const output = await outputRoot(ctx)
  if (output !== undefined) found.push(output)
  return found
}

/** The names that lead from the directory `from` to `to`, which is `from` or inside it. */
function namesFrom(from: string, to: string): string[] {
  const rest = relative(from, to)
  return rest === "" ? [] : rest.split(sep)
}

type Lying = Pick<Place, "root" | "names">

/** Of the ways a directory lies in a root, the one with the fewest names: the root nearest to it. */
function nearest(ways: readonly Lying[]): Lying | undefined {
  return ways.reduce<Lying | undefined>(
    (best, way) => (best && best.names.length <= way.names.length ? best : way),
    undefined,
  )
}

/** How `dir` lies in the roots by how it is spelled alone: nothing is looked at. */
function spelledIn(dir: string, all: readonly Root[]): Lying | undefined {
  return nearest(
    all.flatMap(({ given, real }) =>
      [given, real]
        .filter((spelling) => isInside(dir, spelling))
        .map((spelling) => ({ root: real, names: namesFrom(spelling, dir) })),
    ),
  )
}

/** How a directory spelled inside a root's real path lies in the nearest such root. */
function spelledInReal(dir: string, all: readonly Root[]): Lying | undefined {
  return nearest(
    all.filter(({ real }) => isInside(dir, real)).map(({ real }) => ({ root: real, names: namesFrom(real, dir) })),
  )
}

/** The names of a path as they are written, `.` and `..` among them. */
function writtenNames(path: string): string[] {
  return path.split(sep).filter((name) => name !== "")
}

/** A way into a root by names as written: taken as text below the root, and none when they lead out of it. */
function below(root: string, names: readonly string[]): Lying | undefined {
  const led = resolve(root, names.join(sep))
  return isInside(led, root) ? { root, names: namesFrom(root, led) } : undefined
}

/**
 * How a `dir` that is spelled outside every root lies in one after all: by a name outside them that leads in, such
 * as a link the system keeps (`/tmp` on macOS). Its names are taken one at a time from the top. A link met outside
 * the roots is followed, since what lies there is a person's own, with the names of its target as they are
 * written. The walk ends at the first name that is spelled inside a root or is one, by what it is: the names after
 * that are followed by nobody here, a link among them included, and are refused when they lead out of that root.
 * Undefined when the path leads into no root.
 */
async function ledIn(dir: string, all: readonly Root[]): Promise<Lying | undefined> {
  let at = parse(dir).root
  let names = namesFrom(at, dir)
  for (let links = 0, index = 0; index < names.length; index++) {
    const name = names[index]!
    if (name === ".") continue
    // Outside the roots the directory above is the one the system has: no link is among the names walked so far.
    const next = name === ".." ? dirname(at) : join(at, name)
    const rest = names.slice(index + 1)
    const lying = spelledInReal(next, all)
    if (lying) return below(lying.root, [...lying.names, ...rest])
    const info = await lstat(next, { bigint: true }).catch(() => undefined)
    if (info === undefined) return undefined
    if (info.isSymbolicLink()) {
      const target = ++links > MAX_LINKS ? undefined : await readlink(next).catch(() => undefined)
      if (target === undefined) return undefined
      if (isAbsolute(target)) at = parse(target).root
      names = [...writtenNames(target), ...rest]
      index = -1
      continue
    }
    const root = all.find(({ tree }) => tree.device === info.dev && tree.number === info.ino)
    if (root) return below(root.real, rest)
    at = next
  }
  return undefined
}

/**
 * Finds where the absolute directory `dir` lies among those a call may read: the working directory, the output
 * directory and the directories the `input_dirs` setting adds. A path is inside one when it is spelled inside it,
 * as the directory was given or by its real path, so a path outside them is refused with nothing looked at, in
 * the same words whatever is there. A directory the tools are installed in or keep their grants in holds nothing
 * a call may read.
 */
export async function placeOf(dir: string, ctx: ReadableContext): Promise<Place> {
  if (!isAbsolute(dir)) {
    throw new ToolError("internal_error", "Reading a directory requires an absolute path.")
  }
  const all = await roots(ctx)
  const at = resolve(dir)
  // With no root there is nowhere to lead, and nothing is looked at.
  const lying = spelledIn(at, all) ?? (all.length > 0 ? await ledIn(at, all) : undefined)
  if (!lying) throw outside()
  const kept: Tree[] = []
  for (const own of [ctx.grants?.dir, ctx.ownDir]) {
    const tree = own === undefined ? undefined : await treeOf(own)
    if (tree === undefined) continue
    // A root that is such a directory, or lies in one, is no place to read from.
    const within = await isInTree(lying.root, tree).catch(() => true)
    if (within) throw keptRefusal()
    kept.push(tree)
  }
  return { ...lying, kept }
}
