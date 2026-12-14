import { realpath } from "node:fs/promises"
import { isAbsolute, relative, sep } from "node:path"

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
