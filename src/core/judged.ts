import type { BigIntStats } from "node:fs"
import type { FileHandle } from "node:fs/promises"
import { basename, dirname, resolve, sep } from "node:path"
import { ToolError } from "./errors"
import { reachFile } from "./reach"
import { reachFolder, type ReachedFolder } from "./reach-folder"
import { pathIn, placeOf, type ReadableContext } from "./readable"

/** The longest path that is looked at: no system takes a longer one, and a path is taken apart name by name. */
export const MAX_PATH_LENGTH = 4096

/** How a URL starts: a scheme, then `://`. What starts otherwise is a path, also `file:` and `data:` with no `//`. */
const URL_START = /^[a-z][a-z0-9+.-]*:\/\//i

/** A file a call may read, opened and found to be a plain file. */
export type JudgedFile = {
  /** The real path of the directory a call may read that holds it, and the names from there to it. */
  path: string
  /** Its size in bytes when it was opened. */
  size: number
  /** What the file was when it was opened: which file, how long, and when it was last written and changed. */
  info: BigIntStats
  /** The open file. A tool reads it by reads that name their position, so the position of the open file stays. */
  handle: FileHandle
  /**
   * Opens the file again as it was opened first, for one more reader, and gives the open only when it is the same
   * file by its device and its number there; the call fails as `stale` when the name has come to another file.
   * Each reader takes an open of its own: one open file has one position, which every descriptor made from it
   * shares.
   */
  reopen(): Promise<FileHandle>
  /** Closes the file and every open `reopen` gave or is about to give. Nothing is opened again afterwards. */
  close(): Promise<void>
}

/** The refusal of a name that came to another file, or to none, after the file was opened. */
function changed(): ToolError {
  return new ToolError("stale", "The file changed under its name while the call was reading it.")
}

function closedAlready(): ToolError {
  return new ToolError("internal_error", "A file that was closed is not opened again.")
}

/** Whether two files are one, by device and number. */
function same(a: BigIntStats, b: BigIntStats): boolean {
  return a.dev === b.dev && a.ino === b.ino
}

/** Refuses what is no path of a file or a folder, before anything is looked at: `what` is which of the two. */
function refuseNoPath(path: string, what: "file" | "folder"): void {
  if (URL_START.test(path)) throw new ToolError("invalid_argument", `A ${what} is named by a path, never a URL.`)
  if (path.length > MAX_PATH_LENGTH) throw new ToolError("invalid_argument", "The path is longer than a path can be.")
  if (path.includes("\0")) throw new ToolError("invalid_argument", "The path holds a character no file name can.")
}

/**
 * Reaches the folder at `path`, absolute or relative to the working directory, when a call may read it: the path
 * is spelled inside a directory the call may read, or names one, and no name from there to the folder is a link.
 * A URL is refused before anything is looked at. Whoever reached the folder lets go of it.
 */
export async function reachJudged(path: string, ctx: ReadableContext): Promise<ReachedFolder> {
  refuseNoPath(path, "folder")
  return reachFolder(await placeOf(resolve(ctx.cwd, path), ctx))
}

/**
 * Opens the file at `path`, absolute or relative to the working directory, when a call may read it: the path is
 * spelled inside a directory the call may read, no name from there to the file is a link, and the file is a
 * plain file. A URL is refused before anything is looked at. Whoever opened the file closes it.
 */
export async function openJudged(path: string, ctx: ReadableContext): Promise<JudgedFile> {
  refuseNoPath(path, "file")
  if (path.endsWith(sep)) throw new ToolError("invalid_argument", "The path names a directory, not a file.")
  const absolute = resolve(ctx.cwd, path)
  const name = basename(absolute)
  if (name === "") throw new ToolError("invalid_argument", "The path names no file.")
  const place = await placeOf(dirname(absolute), ctx)
  const first = await reachFile(place, name)

  const opens = [first.handle]
  const reopening = new Set<Promise<unknown>>()
  let closing: Promise<void> | undefined
  const again = async (): Promise<FileHandle> => {
    const next = await reachFile(place, name).catch(() => {
      throw changed()
    })
    // Closed meanwhile, or another file under the name: the open is given back to the system.
    if (closing || !same(next.info, first.info)) {
      await next.handle.close().catch(() => undefined)
      throw closing ? closedAlready() : changed()
    }
    opens.push(next.handle)
    return next.handle
  }
  return {
    path: pathIn(place, [...place.names, name]),
    size: Number(first.info.size),
    info: first.info,
    handle: first.handle,
    close() {
      closing ??= (async () => {
        await Promise.allSettled([...reopening])
        await Promise.all(opens.splice(0).map((handle) => handle.close().catch(() => undefined)))
      })()
      return closing
    },
    reopen() {
      if (closing) return Promise.reject(closedAlready())
      const next = again()
      const settle = () => void reopening.delete(next)
      reopening.add(next)
      next.then(settle, settle)
      return next
    },
  }
}
