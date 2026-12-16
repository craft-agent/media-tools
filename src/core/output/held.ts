import { constants, type BigIntStats } from "node:fs"
import { link, lstat, mkdir, open, rmdir, stat, unlink, type FileHandle } from "node:fs/promises"
import { join } from "node:path"
import { ToolError } from "../errors"
import type { Tree } from "../paths"
import { OUTPUT_DIR_OPTION, outputRefusal } from "./dir"

/**
 * A directory a call writes in, held so that a name is made in it and nowhere else: "Files" in
 * `docs/conventions.md`. Below the output directory a call writes by names alone, as a read reaches a file: no
 * name on the way to a folder or a file is a link. The system at hand keeps the write to the names, in one of
 * two ways.
 *
 * On Linux a directory is held open, and what is made in it is made through the name the system keeps for the
 * held directory itself, so no name is resolved twice. On macOS a file is created by an open that follows no
 * link anywhere on the way. `mkdir`, `link`, `unlink` and `rmdir` take a path there and follow a link on the
 * way, so the directory is told again before each of them, by a walk that follows no link, to be the one that
 * was held; and a file is opened again that way once it has its name, and held to be the file that was written.
 * Between such a look and the call after it a path can still come to lead elsewhere: the look narrows that to a
 * moment, and nothing here promises more than it.
 */

/** macOS: an open told this follows no link anywhere on the way, and fails where one is. */
const O_NOFOLLOW_ANY = 0x20000000

/** macOS: an open told this gives a directory to search alone, and asks no leave to read it. */
const O_SEARCH = 0x40100000

/** Linux: an open told this gives the place alone, and asks no leave to read a directory. */
const O_PATH = 0o10000000

/** Linux: where a process's open files go by their number, each a name for the open file itself. */
const HELD = "/dev/fd"

/** How a new file is opened: for writing, and only where nothing has its name. */
const CREATE = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL

/** macOS: how a name is looked at as itself, a link not followed, and without waiting on a pipe with no writer. */
const LOOK = constants.O_RDONLY | constants.O_NONBLOCK | constants.O_SYMLINK | O_NOFOLLOW_ANY

/** The mode of a directory a call makes, and of a file: what a tool derives from a file can show what it holds. */
export const DIRECTORY_MODE = 0o700
export const FILE_MODE = 0o600

/** The calls a write is made of, as it makes them. A test replaces one to make it fail as a system can. */
export const system: {
  link(existing: string, name: string): Promise<void>
  mkdir(path: string, options: { mode: number }): Promise<unknown>
  open(path: string, flags: number, mode?: number): Promise<FileHandle>
  rmdir(path: string): Promise<void>
  unlink(path: string): Promise<void>
} = { link, mkdir, open, rmdir, unlink }

/** A directory a call writes in. What it makes is made in it, by one name at a time. */
export type HeldDir = {
  /** The directory by its real names, for a result. */
  readonly path: string
  /** What the directory is. */
  readonly info: BigIntStats
  /** Makes the directory `name` in it. Rejects as the system does, with `EEXIST` where the name is taken. */
  makeDir(name: string): Promise<void>
  /** Holds the directory `name` of it. A link, what is no directory and a directory the tools keep are refused. */
  enter(name: string): Promise<HeldDir>
  /** Creates the file `name` in it, open for writing. Rejects as the system does where the name is taken. */
  create(name: string): Promise<FileHandle>
  /**
   * Gives `file`, which has the name `temporary`, the name `name` as well, by a hard link, which replaces
   * nothing. While the link is not made it rejects as the system does, with `EEXIST` where the name is taken,
   * or with a refusal of the directory. Once the link is made, a failure is a `GivenUnsure`: the name may then
   * hold the file.
   */
  name(temporary: string, name: string, file: BigIntStats): Promise<void>
  /** Takes the name of `file` away, and no other file's: a name that has come to hold another one stays. */
  remove(name: string, file: BigIntStats): Promise<void>
  /** Takes the empty directory `dir` away, and no other: a name that has come to hold another one stays. */
  removeDir(name: string, dir: BigIntStats): Promise<void>
  /** Lets go of the directory. */
  close(): Promise<void>
}

/** What the tools keep, which no call writes in. */
type Kept = readonly Tree[]

/** The refusal of a way to a call's folder that a person can mend: it names the setting, and no path. */
function refusal(message: string): ToolError {
  return new ToolError("forbidden", `${message} A person takes it away, or sets output_dir to another directory.`, {
    details: { setting: OUTPUT_DIR_OPTION },
  })
}

/** The refusal of a link on the way, in the same words whatever the link leads to. */
function throughLink(): ToolError {
  return refusal("A name on the way to a call's folder is a link, and a file is never written through a link.")
}

/** The refusal of a name on the way that holds a file, or anything else that is no directory. */
function noDirectory(): ToolError {
  return refusal("A name on the way to a call's folder is taken by what is no directory.")
}

/** The failure of a call that found another directory or file than the one it made or judged, or none. */
export function changed(): ToolError {
  return new ToolError("stale", "The output directory changed under the call while it was writing.")
}

/**
 * The failure of a name that was given and could not be told to hold its file: the link is made, so the file may
 * be there. `reason` is what a call fails with.
 */
export class GivenUnsure extends Error {
  constructor(readonly reason: ToolError) {
    super(reason.message)
    this.name = "GivenUnsure"
  }
}

/**
 * Holds a name that was just given to be `file`'s: `look` tells what the name holds, a link not followed. The
 * link is made by now, so whatever is found amiss, or cannot be found out, is a `GivenUnsure`.
 */
async function tellGiven(look: () => Promise<BigIntStats>, file: BigIntStats): Promise<void> {
  const told = await look().catch((error: unknown) => {
    if (codeOf(error) === "ELOOP" || isGone(error)) throw new GivenUnsure(changed())
    const code = codeOf(error)
    throw new GivenUnsure(
      new ToolError(
        "upstream_error",
        "A file was given its name, and the name could not be looked at again to tell that it holds the file.",
        {
          cause: error,
          details: { setting: OUTPUT_DIR_OPTION, ...(typeof code === "string" ? { system: code } : {}) },
        },
      ),
    )
  })
  if (!same(told, file)) throw new GivenUnsure(changed())
}

/** The refusal of every write on a system that cannot keep one to its names. */
function noWay(): ToolError {
  return new ToolError(
    "upstream_error",
    "This system gives no way to write a file without following a link on the way to it, so no file is written. On Linux, /proc must be mounted and /dev/fd lead to it.",
  )
}

/** The system's word for what stopped a call, such as `EEXIST`; undefined where the failure has none. */
export function codeOf(error: unknown): string | undefined {
  const code = error instanceof Error && "code" in error ? error.code : undefined
  return typeof code === "string" ? code : undefined
}

/** Whether what was looked for is not there, or lies under what is no directory. */
function isGone(error: unknown): boolean {
  return codeOf(error) === "ENOENT" || codeOf(error) === "ENOTDIR"
}

/** Whether two files or directories are one, by device and number. */
function same(a: Pick<BigIntStats, "dev" | "ino">, b: Pick<BigIntStats, "dev" | "ino">): boolean {
  return a.dev === b.dev && a.ino === b.ino
}

/** One name of a directory. What is a path, or leads up or nowhere, is a mistake of whoever passed it. */
function child(name: string): string {
  if (name === "" || name === "." || name === ".." || name.includes("/") || name.includes("\0")) {
    throw new ToolError("internal_error", "What is made in a held directory has one name, and no path.")
  }
  return name
}

/** Refuses what is no directory a call may write in: a link, another kind of file, a directory the tools keep. */
function admit(info: BigIntStats, kept: Kept): void {
  if (info.isSymbolicLink()) throw throughLink()
  if (!info.isDirectory()) throw noDirectory()
  if (kept.some((tree) => tree.device === info.dev && tree.number === info.ino)) throw outputRefusal("kept")
}

/** What an open file or directory is, with the open given back to the system. */
async function toldAndClosed(handle: FileHandle): Promise<BigIntStats> {
  try {
    return await handle.stat({ bigint: true })
  } finally {
    await handle.close().catch(() => undefined)
  }
}

/**
 * Linux: fails unless the name the system keeps for an open directory leads to that directory. Where it leads
 * elsewhere or nowhere, what is made through it would be made elsewhere, so nothing is.
 */
async function leadsBack(handle: FileHandle, info: BigIntStats, held: string): Promise<void> {
  const named = await stat(`${held}/${handle.fd}`, { bigint: true }).catch(() => undefined)
  if (named === undefined || !same(named, info)) throw noWay()
}

/** Linux: the directory behind an open handle, with every name made through the handle's own name in `held`. */
function heldByHandle(handle: FileHandle, info: BigIntStats, path: string, kept: Kept, held: string): HeldDir {
  const at = (name: string): string => `${held}/${handle.fd}/${child(name)}`
  /** What a name of the directory holds, a link not followed; undefined where it holds nothing that can be told. */
  const toldAt = async (name: string): Promise<BigIntStats | undefined> =>
    system.open(at(name), O_PATH | constants.O_NOFOLLOW).then(toldAndClosed, () => undefined)
  return {
    path,
    info,
    makeDir: async (name) => void (await system.mkdir(at(name), { mode: DIRECTORY_MODE })),
    async enter(name) {
      const next = await system.open(at(name), O_PATH | constants.O_NOFOLLOW).catch((error: unknown) => {
        throw codeOf(error) === "ELOOP" ? throughLink() : error
      })
      try {
        const told = await next.stat({ bigint: true })
        admit(told, kept)
        await leadsBack(next, told, held)
        return heldByHandle(next, told, join(path, name), kept, held)
      } catch (error) {
        await next.close().catch(() => undefined)
        throw error
      }
    },
    create: async (name) => system.open(at(name), CREATE | constants.O_NOFOLLOW, FILE_MODE),
    async name(temporary, name, file) {
      await system.link(at(temporary), at(name))
      // The link is made in the held directory. What it gave the name is whatever the temporary name held.
      await tellGiven(() => system.open(at(name), O_PATH | constants.O_NOFOLLOW).then(toldAndClosed), file)
    },
    async remove(name, file) {
      const told = await toldAt(name)
      if (told !== undefined && same(told, file)) await system.unlink(at(name))
    },
    async removeDir(name, dir) {
      const told = await toldAt(name)
      if (told !== undefined && same(told, dir)) await system.rmdir(at(name))
    },
    close: () => handle.close(),
  }
}

/** macOS: the directory at a path of real names, told again before each call that takes the path. */
function heldByPath(path: string, info: BigIntStats, kept: Kept): HeldDir {
  const at = (name: string): string => join(path, child(name))
  /** Fails unless the path still leads to the held directory, with no link on the way. */
  const here = async (): Promise<void> => {
    const handle = await system.open(path, O_SEARCH | O_NOFOLLOW_ANY).catch((error: unknown) => {
      throw codeOf(error) === "ELOOP" ? throughLink() : isGone(error) ? changed() : error
    })
    if (!same(await toldAndClosed(handle), info)) throw changed()
  }
  /**
   * What a name of the directory holds, a link not followed; undefined where it holds nothing that can be told.
   * It needs no leave to read what the name holds. Only the name itself is kept from being followed: the way to
   * it is the directory's, which was told a moment before.
   */
  const toldAt = async (name: string): Promise<BigIntStats | undefined> =>
    lstat(at(name), { bigint: true }).catch(() => undefined)
  return {
    path,
    info,
    async makeDir(name) {
      await here()
      await system.mkdir(at(name), { mode: DIRECTORY_MODE })
    },
    async enter(name) {
      await here()
      const told = await toldAndClosed(
        await system.open(at(name), O_SEARCH | O_NOFOLLOW_ANY).catch((error: unknown) => {
          throw codeOf(error) === "ELOOP" ? throughLink() : codeOf(error) === "ENOTDIR" ? noDirectory() : error
        }),
      )
      admit(told, kept)
      return heldByPath(at(name), told, kept)
    },
    async create(name) {
      await here()
      return system.open(at(name), CREATE | O_NOFOLLOW_ANY, FILE_MODE).catch((error: unknown) => {
        throw codeOf(error) === "ELOOP" ? throughLink() : error
      })
    },
    async name(temporary, name, file) {
      await here()
      await system.link(at(temporary), at(name))
      // The link took a path: a link put on the way since the look above would have led the name elsewhere.
      await tellGiven(() => system.open(at(name), LOOK).then(toldAndClosed), file)
    },
    async remove(name, file) {
      await here()
      const told = await toldAt(name)
      if (told !== undefined && same(told, file)) await system.unlink(at(name))
    },
    async removeDir(name, dir) {
      await here()
      const told = await toldAt(name)
      if (told !== undefined && same(told, dir)) await system.rmdir(at(name))
    },
    close: () => Promise.resolve(),
  }
}

/**
 * Holds the directory that was judged, by its real path, when it is still the directory it was: one that is gone
 * from its path, or another directory under its name, fails the call as `stale`. `kept` are the directories the
 * tools keep their own files in, which no directory entered from here may be. `held` is where the system keeps
 * the names of a process's open files, on Linux.
 */
export async function holdDir(tree: Tree, kept: Kept, held = HELD): Promise<HeldDir> {
  const judged = { dev: tree.device, ino: tree.number }
  if (process.platform === "darwin") {
    // The path was a real one a moment ago: a link on it now is a change since, as a directory that is gone is.
    const handle = await system.open(tree.path, O_SEARCH | O_NOFOLLOW_ANY).catch((error: unknown) => {
      throw codeOf(error) === "ELOOP" || isGone(error) ? changed() : error
    })
    const info = await toldAndClosed(handle)
    if (!same(info, judged)) throw changed()
    return heldByPath(tree.path, info, kept)
  }
  if (process.platform !== "linux") throw noWay()
  const handle = await system.open(tree.path, O_PATH | constants.O_DIRECTORY).catch((error: unknown) => {
    throw codeOf(error) === "ELOOP" || isGone(error) ? changed() : error
  })
  try {
    const info = await handle.stat({ bigint: true })
    if (!same(info, judged)) throw changed()
    await leadsBack(handle, info, held)
    return heldByHandle(handle, info, tree.path, kept, held)
  } catch (error) {
    await handle.close().catch(() => undefined)
    throw error
  }
}
