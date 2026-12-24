import { constants, type BigIntStats } from "node:fs"
import { open, readlink, type FileHandle } from "node:fs/promises"
import { ToolError } from "./errors"
import { keptRefusal, pathIn, type Place } from "./readable"

/**
 * How every file is opened: for reading, and without waiting on a pipe that has no writer, so what is not a plain
 * file is told apart once it is open instead of hanging the open.
 */
export const READ = constants.O_RDONLY | constants.O_NONBLOCK

/**
 * macOS: an open told this follows no link anywhere on the way, and fails where one is. `node:fs` does not name
 * the flag, and the system refuses it beside `O_NOFOLLOW`.
 */
export const O_NOFOLLOW_ANY = 0x20000000

/**
 * macOS: an open told this gives a directory to search alone, and asks no leave to read it. `node:fs` does not
 * name the flag, which is `O_EXEC` with `O_DIRECTORY`.
 */
export const O_SEARCH = 0x40100000

/**
 * Linux: an open told this gives the place alone: nothing is read through it, and it asks no leave to read a
 * directory. `node:fs` does not name the flag.
 */
export const O_PATH = 0o10000000

/**
 * Linux: where a process's open files go by their number, each a name for the open file itself. `/dev/fd` leads to
 * the directory procfs keeps of the process, and is the name this package hands a program its files by as well.
 */
export const HELD = "/dev/fd"

/** A plain file that was opened, with what it is. */
export type Reached = { handle: FileHandle; info: BigIntStats }

function notPlain(): ToolError {
  return new ToolError(
    "invalid_argument",
    "The path is no plain file (it is a link, a directory or something else), and a file is never read through a link.",
  )
}

/** The refusal of a link on the way to a file, in the same words whatever the link leads to. */
function throughLink(): ToolError {
  return new ToolError(
    "invalid_argument",
    "A name on the way to the file is a link, and a file is never read through a link. Name the file by where the link leads.",
  )
}

function notThere(): ToolError {
  return new ToolError("not_found", "No file is at the path.")
}

export function unread(): ToolError {
  return new ToolError("not_found", "The file could not be read.")
}

/** The refusal of every file on a system that cannot open one by its names alone. */
export function noWay(): ToolError {
  return new ToolError(
    "upstream_error",
    "This system gives no way to open a file without following a link on the way to it, so no file is read. On Linux, /proc must be mounted and /dev/fd lead to it.",
  )
}

/** Refuses a directory that is one the tools keep their own files in, told by what it is. */
export function refuseKept(dir: BigIntStats, place: Place): void {
  if (place.kept.some((tree) => tree.device === dir.dev && tree.number === dir.ino)) throw keptRefusal()
}

/** The refusal of a name that could not be opened; `link` is that of a link the open did not follow. */
function refusalOf(error: unknown, link: () => ToolError): ToolError {
  const code = error instanceof Error && "code" in error ? error.code : undefined
  if (code === "ELOOP") return link()
  // A name under what is no directory is a name that is not there.
  return code === "ENOENT" || code === "ENOTDIR" ? notThere() : unread()
}

/** What an open file or directory is; one the system does not tell of is one that could not be read. */
export async function told(handle: FileHandle): Promise<BigIntStats> {
  return handle.stat({ bigint: true }).catch(() => {
    throw unread()
  })
}

/** The open file once it is found to be a plain one; what is not is closed and refused. */
async function plain(handle: FileHandle): Promise<Reached> {
  try {
    const info = await told(handle)
    if (!info.isFile()) throw notPlain()
    return { handle, info }
  } catch (error) {
    await handle.close().catch(() => undefined)
    throw error
  }
}

/**
 * macOS: opens the file by a walk that follows no link. A link on the way fails an open whatever it leads to, and
 * a link under the last name is opened as itself, which is no plain file, instead of being followed.
 *
 * Each directory on the way is first told by what it is, through an open of its own that follows no link either,
 * so that one the tools keep is refused before anything in it is looked for.
 */
async function openByNames(place: Place, name: string): Promise<Reached> {
  for (let count = 1; count <= place.names.length; count++) {
    const dir = await open(pathIn(place, place.names.slice(0, count)), O_SEARCH | O_NOFOLLOW_ANY).catch(
      (error: unknown) => {
        throw refusalOf(error, throughLink)
      },
    )
    try {
      refuseKept(await told(dir), place)
    } finally {
      await dir.close().catch(() => undefined)
    }
  }
  const path = pathIn(place, [...place.names, name])
  const handle = await open(path, READ | constants.O_SYMLINK | O_NOFOLLOW_ANY).catch((error: unknown) => {
    throw refusalOf(error, throughLink)
  })
  return plain(handle)
}

/**
 * Linux: opens the file by going from the root one name at a time. Each directory is held open and the next name
 * is opened in it, through the name the system keeps for the held directory itself, and never through a link: a
 * link is seen as one before anything it leads to. `held` is where the system keeps those names; where it keeps
 * none, a name that is there would read as one that is not, so that is told first and no file is read.
 */
export async function openFromHeld(place: Place, name: string, held = HELD): Promise<Reached> {
  let at = await open(place.root, O_PATH | constants.O_DIRECTORY).catch(() => {
    throw unread()
  })
  const inHeld = (part: string, flags: number, link: () => ToolError): Promise<FileHandle> =>
    open(`${held}/${at.fd}/${part}`, flags).catch((error: unknown) => {
      throw refusalOf(error, link)
    })
  try {
    await readlink(`${held}/${at.fd}`).catch(() => {
      throw noWay()
    })
    for (const part of place.names) {
      const next = await inHeld(part, O_PATH | constants.O_NOFOLLOW, throughLink)
      await at.close().catch(() => undefined)
      at = next
      const info = await told(at)
      if (info.isSymbolicLink()) throw throughLink()
      if (!info.isDirectory()) throw notThere()
      refuseKept(info, place)
    }
    return await plain(await inHeld(name, READ | constants.O_NOFOLLOW, notPlain))
  } finally {
    await at.close().catch(() => undefined)
  }
}

/**
 * Opens the plain file `name` of the directory at `place`, reached from the place's root by names alone: no name
 * on the way is a link, and neither is the file's own. A link is refused as a link, in the same words whatever it
 * leads to, so nothing a link leads to is ever looked at. The system at hand keeps the open to the names, and one
 * that offers no way to reads no file: an open that could be led elsewhere is not made at all.
 */
export async function reachFile(place: Place, name: string): Promise<Reached> {
  if (process.platform === "darwin") return openByNames(place, name)
  if (process.platform === "linux") return openFromHeld(place, name)
  throw noWay()
}
