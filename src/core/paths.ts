import { realpath, stat } from "node:fs/promises"
import { dirname, isAbsolute, relative, sep } from "node:path"

/**
 * A name as a volume that folds case and form takes it: taken apart into letters and their marks, and its
 * letters brought to one case by way of the other, so that a letter with several forms in a case comes out as
 * one. `ſ` comes out as `s`, `ß` and `ẞ` as `ss`, and `ς` as `σ`, which a single change of case leaves apart.
 * Two names that are alike under it may be one name on such a volume: what was judged to lie apart must still
 * lie apart there, and one file can be found under either.
 *
 * It takes for one whatever differs only in case or form, and at times more than a volume does. A volume that
 * takes two names for one by another rule, such as characters it passes over, is not followed in that.
 */
export function folded(name: string): string {
  return name.normalize("NFD").toLowerCase().toUpperCase().toLowerCase().normalize("NFD")
}

/** Whether the real path `path` is the real path `root` or inside it. Neither is resolved here. */
export function isInside(path: string, root: string): boolean {
  const from = relative(root, path)
  return from === "" || !(from === ".." || from.startsWith(`..${sep}`) || isAbsolute(from))
}

/** Whether `dir` is `root` or inside it, compared by real path; a path that cannot be resolved is not. */
export async function isWithin(dir: string, root: string): Promise<boolean> {
  try {
    return isInside(await realpath(dir), await realpath(root))
  } catch {
    return false
  }
}

/**
 * A directory told by its real path and by what it is: its device and its number there. One directory can go by
 * several names (another spelling on a volume that folds case, a firmlink, a mount of it elsewhere), so its real
 * path alone does not say what is inside it.
 */
export type Tree = { path: string; device: bigint; number: bigint }

/**
 * The tree `dir` is; undefined when it is no directory that can be read, or when its real path does not lead back
 * to it: a name that is no text reads as another name, which could be another directory's.
 */
export async function treeOf(dir: string): Promise<Tree | undefined> {
  try {
    const path = await realpath(dir)
    const info = await stat(path, { bigint: true })
    const given = await stat(dir, { bigint: true })
    if (!info.isDirectory() || info.dev !== given.dev || info.ino !== given.ino) return undefined
    return { path, device: info.dev, number: info.ino }
  } catch {
    return undefined
  }
}

/**
 * Whether the real path `path` is `tree` or inside it: by how it is spelled, or because one of the directories
 * above it is the tree itself under another name. Rejects when a directory above the path cannot be read.
 */
export async function isInTree(path: string, tree: Tree): Promise<boolean> {
  if (isInside(path, tree.path)) return true
  for (let at = path; ; at = dirname(at)) {
    const info = await stat(at, { bigint: true })
    if (info.dev === tree.device && info.ino === tree.number) return true
    if (dirname(at) === at) return false
  }
}
