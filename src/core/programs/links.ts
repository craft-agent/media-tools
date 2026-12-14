import { lstat, readlink, realpath } from "node:fs/promises"
import { dirname, isAbsolute, join, parse, sep } from "node:path"
import { isInside } from "../paths"

/** The most links one path is followed through; a system gives up after about as many. */
const MAX_LINKS = 40

/**
 * Where the absolute `path` leads, by real path, when that is outside `tree` and no link on the way lies in
 * `tree`; undefined otherwise, and when the path leads nowhere or is relative. `tree` is a directory given by its
 * real path.
 *
 * The links are followed one at a time, since the real path alone does not show the way that led to it. A link
 * the tree holds is the tree's to point anywhere, so following one would let the tree choose where a path that
 * starts outside it ends. A `..` is taken from where the way has led, as the system takes it, never cut out of the
 * path as it is written: after a link the two differ.
 */
export async function leadsOutside(path: string, tree: string): Promise<string | undefined> {
  if (!isAbsolute(path)) return undefined
  let reached = parse(path).root
  let ahead = path.slice(reached.length).split(sep)
  let links = 0
  try {
    while (ahead.length > 0) {
      const part = ahead.shift()!
      if (part === "" || part === ".") continue
      if (part === "..") {
        reached = dirname(reached)
        continue
      }
      const next = join(reached, part)
      const info = await lstat(next)
      if (!info.isSymbolicLink()) {
        // Whatever follows a name is read inside it, so the name has to be a directory, as the system requires.
        if (ahead.length > 0 && !info.isDirectory()) return undefined
        reached = next
        continue
      }
      // The link lies in the directory reached so far, which is judged by its real path: a volume that folds case
      // lets one directory be spelled in several ways.
      if (isInside(await realpath(reached), tree) || ++links > MAX_LINKS) return undefined
      const target = await readlink(next)
      if (isAbsolute(target)) reached = parse(target).root
      ahead = [...target.split(sep), ...ahead]
    }
    const end = await realpath(reached)
    return isInside(end, tree) ? undefined : end
  } catch {
    return undefined
  }
}
