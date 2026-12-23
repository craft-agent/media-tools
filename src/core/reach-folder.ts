import { constants, type BigIntStats } from "node:fs"
import { lstat, open, opendir, readlink, type FileHandle } from "node:fs/promises"
import { ToolError } from "./errors"
import { HELD, O_NOFOLLOW_ANY, O_PATH, O_SEARCH, READ, noWay, refuseKept, told, unread, type Reached } from "./reach"
import { pathIn, type Place } from "./readable"

/**
 * How a folder is reached to be listed and read, as a file is reached to be opened: by names alone. No name on
 * the way to it is a link, neither is its own, and no directory the tools keep their own files in is entered.
 */

/** The refusal of a link on the way to a folder, or under its own name, in the same words whatever it leads to. */
function folderThroughLink(): ToolError {
  return new ToolError(
    "invalid_argument",
    "The folder is a link, or a name on the way to it is one, and nothing is read through a link. Name the folder by where the link leads.",
  )
}

function noFolder(): ToolError {
  return new ToolError("not_found", "No folder is at the path.")
}

function notFolder(): ToolError {
  return new ToolError("invalid_argument", "The path is no folder: it is a file or something else.")
}

/** The failure of a read whose folder came to be another one, or none, while the call was reading it. */
function folderChanged(): ToolError {
  return new ToolError("stale", "The folder changed under its name while the call was reading it.")
}

/** What a name of a folder holds, as far as a read tells it: a link is told as one, and never followed. */
export const ENTRY_KINDS = ["file", "directory", "link", "other"] as const

/** One of {@link ENTRY_KINDS}. */
export type EntryKind = (typeof ENTRY_KINDS)[number]

/** One name of a folder, with what it holds. */
export type Entry = { name: string; kind: EntryKind }

/**
 * What a name of a folder gave when it was opened to be read: a plain file, open; something else, which is not
 * read, with what the system tells of it; nothing; or what could not be opened or told.
 */
export type OpenedEntry =
  | ({ kind: "file" } & Reached)
  | { kind: Exclude<EntryKind, "file">; info: BigIntStats }
  | { kind: "absent" }
  | { kind: "unread" }

/** A folder that was reached by its names alone, and from which what is read is read. */
export type ReachedFolder = {
  /** The real path of the folder. */
  path: string
  /** What the folder is. */
  info: BigIntStats
  /**
   * Each name the folder holds with what it holds, in the order the system gives them. Fails as `stale` where
   * the folder is found to be another one, or none, before it is listed or once it was: what a listing gave
   * before it failed is not the folder's, and whoever listed keeps none of it. Fails as a file that could not
   * be read where the folder may not be listed, or a name in it cannot be told.
   */
  entries(): AsyncIterable<Entry>
  /**
   * Opens the name `name` of the folder to be read, a link not followed. What the name holds is looked at
   * first, and what is seen to be no plain file is not opened. Whoever gets a file closes it. Fails as `stale`
   * where the folder is found to be another one, or none.
   */
  open(name: string): Promise<OpenedEntry>
  /** Lets go of the folder. */
  close(): Promise<void>
}

/** What a file, a directory, a link or anything else is, by what the system tells of it. */
function kindOf(told: { isSymbolicLink(): boolean; isDirectory(): boolean; isFile(): boolean }): EntryKind {
  if (told.isSymbolicLink()) return "link"
  return told.isDirectory() ? "directory" : told.isFile() ? "file" : "other"
}

/** The system's word for what stopped a call, such as `ENOENT`. */
function codeOf(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : undefined
}

/** A name of a folder is one name: no path, and neither the folder itself nor the one above it. */
function oneName(name: string): string {
  if (name === "" || name === "." || name === ".." || name.includes("/") || name.includes("\0")) {
    throw new ToolError("internal_error", "A name of a folder is one name, and no path.")
  }
  return name
}

/**
 * The names a folder holds, read from where `path` leads. A name the folder gives no kind for is looked at, a
 * link not followed: one that is gone by then is left out, and one that cannot be looked at fails the listing,
 * since a listing that left it out would not be whole. A runtime that looks at such a name itself fails the
 * listing for either, and the listing then fails as one that could not be read.
 */
async function* listed(path: string): AsyncIterable<Entry> {
  const dir = await opendir(path).catch(() => {
    throw unread()
  })
  try {
    for (;;) {
      const entry = await dir.read().catch(() => {
        throw unread()
      })
      if (entry === null) return
      const known =
        entry.isSymbolicLink() ||
        entry.isDirectory() ||
        entry.isFile() ||
        entry.isFIFO() ||
        entry.isSocket() ||
        entry.isBlockDevice() ||
        entry.isCharacterDevice()
      const told = known
        ? entry
        : await lstat(`${path}/${entry.name}`).catch((error: unknown) => {
            if (codeOf(error) === "ENOENT") return undefined
            throw unread()
          })
      if (told !== undefined) yield { name: entry.name, kind: kindOf(told) }
    }
  } finally {
    await dir.close().catch(() => undefined)
  }
}

/**
 * What the name at `at` gave when it was opened to be read. The name is looked at first, a link not followed,
 * and what is seen to be no plain file is not opened: a directory that may not be read is told as a directory,
 * and what could wait or act on being opened is left alone. A plain file is opened by an open with `flags`, which
 * follow no link either and wait for nothing, and is then told by what it is, since the name can have come to
 * hold something else between the look and the open.
 */
async function openedAt(at: string, flags: number): Promise<OpenedEntry> {
  /** What a look or an open that failed says of the name: nothing is there, or it could not be told. */
  const failed = (error: unknown): "absent" | "unread" => (codeOf(error) === "ENOENT" ? "absent" : "unread")
  const seen = await lstat(at, { bigint: true }).catch(failed)
  if (typeof seen === "string") return { kind: seen }
  const kind = kindOf(seen)
  if (kind !== "file") return { kind, info: seen }
  const handle = await open(at, flags).catch(failed)
  if (typeof handle === "string") return { kind: handle }
  const info = await handle.stat({ bigint: true }).catch(() => undefined)
  if (info?.isFile()) return { kind: "file", handle, info }
  await handle.close().catch(() => undefined)
  return info === undefined ? { kind: "unread" } : { kind: kindOf(info) as Exclude<EntryKind, "file">, info }
}

/**
 * macOS: reaches the folder by a walk that follows no link. Each directory on the way, and the folder itself, is
 * told by an open of its own that follows no link, so that one the tools keep is refused before anything in it
 * is looked for. The folder is listed and read by its path, and told to be the folder that was reached before it
 * is listed and after each read. A folder that is another one in between and the same again is not told: the
 * looks narrow that to a moment, and nothing here promises more than they tell.
 */
async function folderByNames(place: Place): Promise<ReachedFolder> {
  const lookAt = async (count: number): Promise<BigIntStats> => {
    const dir = await open(pathIn(place, place.names.slice(0, count)), O_SEARCH | O_NOFOLLOW_ANY).catch(
      (error: unknown) => {
        const code = codeOf(error)
        if (code === "ELOOP") throw folderThroughLink()
        if (code === "ENOTDIR") throw count < place.names.length ? noFolder() : notFolder()
        throw code === "ENOENT" ? noFolder() : unread()
      },
    )
    try {
      const info = await told(dir)
      refuseKept(info, place)
      return info
    } finally {
      await dir.close().catch(() => undefined)
    }
  }
  let info = await lookAt(0)
  for (let count = 1; count <= place.names.length; count++) info = await lookAt(count)
  const path = pathIn(place, place.names)
  const still = async (): Promise<void> => {
    const now = await lookAt(place.names.length).catch(() => undefined)
    if (now === undefined || now.dev !== info.dev || now.ino !== info.ino) throw folderChanged()
  }
  return {
    path,
    info,
    async *entries() {
      await still()
      try {
        yield* listed(path)
      } finally {
        // Told again however the listing ended: one that failed, or was left early, may have been of another folder.
        await still()
      }
    },
    async open(name) {
      const entry = await openedAt(`${path}/${oneName(name)}`, READ | constants.O_SYMLINK | O_NOFOLLOW_ANY)
      // What was opened was opened in the folder that was reached only if the folder is still under its name.
      await still().catch(async (error: unknown) => {
        if (entry.kind === "file") await entry.handle.close().catch(() => undefined)
        throw error
      })
      return entry
    },
    close: () => Promise.resolve(),
  }
}

/**
 * Linux: reaches the folder by going from the root one name at a time, each directory held open and the next
 * name opened in it, and holds the folder itself. It is listed, and each of its names opened, through the name
 * the system keeps for the held folder, so what is read is read from it wherever its path has come to lead.
 */
export async function folderFromHeld(place: Place, held = HELD): Promise<ReachedFolder> {
  let at = await open(place.root, O_PATH | constants.O_DIRECTORY).catch(() => {
    throw unread()
  })
  try {
    await readlink(`${held}/${at.fd}`).catch(() => {
      throw noWay()
    })
    let info = await told(at)
    for (const [index, part] of place.names.entries()) {
      const next = await open(`${held}/${at.fd}/${part}`, O_PATH | constants.O_NOFOLLOW).catch((error: unknown) => {
        const code = codeOf(error)
        if (code === "ELOOP") throw folderThroughLink()
        throw code === "ENOENT" || code === "ENOTDIR" ? noFolder() : unread()
      })
      await at.close().catch(() => undefined)
      at = next
      info = await told(at)
      if (info.isSymbolicLink()) throw folderThroughLink()
      if (!info.isDirectory()) throw index < place.names.length - 1 ? noFolder() : notFolder()
      refuseKept(info, place)
    }
    const folder = at
    const within = `${held}/${folder.fd}`
    return {
      path: pathIn(place, place.names),
      info,
      entries: () => listed(within),
      open: async (name) => openedAt(`${within}/${oneName(name)}`, READ | constants.O_NOFOLLOW),
      close: () => folder.close(),
    }
  } catch (error) {
    await at.close().catch(() => undefined)
    throw error
  }
}

/**
 * Reaches the folder at `place` by names alone, to list it and to read what it holds: no name on the way is a
 * link, and neither is the folder's own. A link is refused as a link, in the same words whatever it leads to.
 * Whoever reached the folder lets go of it.
 */
export async function reachFolder(place: Place): Promise<ReachedFolder> {
  if (process.platform === "darwin") return folderByNames(place)
  if (process.platform === "linux") return folderFromHeld(place)
  throw noWay()
}
