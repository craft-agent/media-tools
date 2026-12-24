import { createHash, randomBytes } from "node:crypto"
import type { BigIntStats } from "node:fs"
import type { FileHandle } from "node:fs/promises"
import { ToolError, isToolError } from "../errors"
import { abortError } from "../exec"
import { treeOf, type Tree } from "../paths"
import type { ToolContext } from "../tool"
import { OUTPUT_DIR_OPTION, judgeOutputDir, type OutputContext } from "./dir"
import { DIRECTORY_MODE, FILE_MODE, GivenUnsure, changed, codeOf, holdDir, type HeldDir } from "./held"

/**
 * The folder of a call that writes, and the files in it: "Files" in `docs/conventions.md`. A call gets a new
 * folder under its domain's folder, `<output_dir>/<domain>/<time>/`, made when it writes its first file. A file
 * appears whole or not at all, and nothing is overwritten or deleted.
 */

/** The most files a call writes. */
export const MAX_FILES_WRITTEN = 100

/** The last number a folder's name takes when the names before it are taken. */
export const MAX_FOLDER_NUMBER = 99

/** How many random bytes name a temporary file, so two writes never share one. */
const TEMPORARY_BYTES = 8

/** The bits of a mode that say who may read, write and enter. */
const PERMISSION_BITS = 0o777

/** The name of the record, which no file of a call takes. */
export const RECORD_NAME = "record.json"

/**
 * A file's name: lowercase letters, digits, `-`, `_` and `.`, from a letter or a digit on, at most 100
 * characters. A file system may fold case and reserve characters, and a name of these reads the same on each.
 * A temporary name starts with a dot, so it is no file's.
 */
export const FILE_NAME = /^[a-z0-9][a-z0-9._-]{0,99}$/

/** A domain as a tool's ID has it: one part of it, or several joined by `_`. */
const DOMAIN = /^[a-z][a-z0-9]*(?:_[a-z][a-z0-9]*)*$/

/** The parts of a call's context a write reads. */
export type WritingContext = OutputContext & Pick<ToolContext, "signal">

/** A file a call wrote: its name in the call's folder, its size, and the SHA-256 of its bytes in lowercase hex. */
export type Written = { name: string; size_bytes: number; sha256: string }

/** What a file is written from: its bytes, or its bytes as they come. */
export type Content = Uint8Array | AsyncIterable<Uint8Array>

/** The writing of one call. */
export type Output = {
  /**
   * The call's folder by its real path; undefined until a file of the call has its name there, or may have it.
   */
  readonly folder: string | undefined
  /** The files written so far, in the order they were written: a list of its own each time, which changes nothing. */
  readonly files: readonly Readonly<Written>[]
  /**
   * Writes `content` as the file `name` of the call's folder, which is made with the first file. The file is
   * written under a temporary name, synced, and then given its name by a hard link, which fails where the name
   * is taken. A write that fails or is cancelled before that leaves nothing under the name, which the call may
   * then give to another file. One that fails once the link is made may have left the file: its name is given to
   * no other, and the folder stays.
   */
  write(name: string, content: Content): Promise<Readonly<Written>>
  /**
   * Writes the record of the call, the same way and last. It is asked for once, and from then on the call writes
   * no more, also where the record could not be written. `make` gives the record's bytes from the files the call
   * wrote, once every write before it has ended; what it throws reaches the tool as it is. A call that wrote no
   * file has no record, and neither has one a name of which may hold a file that could not be told: that write's
   * failure is the record's. The record is no file of the call, so `files` does not list it.
   */
  writeRecord(
    make: (files: readonly Readonly<Written>[]) => Uint8Array | Promise<Uint8Array>,
  ): Promise<Readonly<Written>>
  /**
   * Ends the call's writing, however the call ended, once: a second call does nothing more. A folder that holds
   * no file is removed again, where it is still the folder the call made; one that holds files stays as it is.
   */
  close(): Promise<void>
}

/** A call's folder, held, with the folder of its domain that holds it. */
type Folder = { name: string; dir: HeldDir; parent: HeldDir }

/** What a failure to tidy up is answered with: it fails no call. */
function noop(): void {}

/** A use that is refused at once. The refusal is answered here as well, so one nobody waits for fails nothing else. */
function refused(error: ToolError): Promise<never> {
  const rejected = Promise.reject(error)
  rejected.catch(noop)
  return rejected
}

/** A failure of the file system of the output directory, which names the setting and the system's word for it. */
function failed(message: string, cause: unknown): ToolError {
  const system = codeOf(cause)
  return new ToolError("upstream_error", `${message} A person sets output_dir to a directory that can be written to.`, {
    cause,
    details: system === undefined ? { setting: OUTPUT_DIR_OPTION } : { setting: OUTPUT_DIR_OPTION, system },
  })
}

/** The failure of a write where a file is refused its name by a hard link, as a file system without them does. */
function noLinks(cause: unknown): ToolError {
  return failed(
    "The file system of the output directory did not let a file be given a second name (a hard link), which is how a file is named without replacing another, so nothing is written there.",
    cause,
  )
}

/** The failure of a call whose folder or file has other permissions than it asked for, as where none are kept. */
function notAsAsked(): ToolError {
  return failed(
    "What the call was making did not come out with the permissions it was asked to be made with, private to its owner, so it is not written.",
    undefined,
  )
}

/** Whether what a call made has the permissions it asked for, and no others. */
function hasMode(info: BigIntStats, mode: number): boolean {
  return (Number(info.mode) & PERMISSION_BITS) === mode
}

/** The failure of a write whose name something took in the folder of the call, which only the call writes in. */
function nameTaken(): ToolError {
  return new ToolError(
    "stale",
    "A name in the folder of the call was taken before a file was given it. Nothing was replaced.",
  )
}

/** A use of the writing that is a mistake of the tool, never of a caller. */
function misuse(message: string): ToolError {
  return new ToolError("internal_error", message)
}

/** The time as `YYYYMMDD-HHMMSS`, in UTC. */
export function stampOf(time: Date): string {
  return time.toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-")
}

/** The directories the tools keep their own files in, each told by what it is; one that is not there is left out. */
async function keptTrees(ctx: OutputContext): Promise<Tree[]> {
  const trees: Tree[] = []
  for (const dir of [ctx.ownDir, ctx.grants?.dir]) {
    const tree = dir === undefined ? undefined : await treeOf(dir)
    if (tree !== undefined) trees.push(tree)
  }
  return trees
}

/** Holds the directory `name` of `dir`, made where it was not there. */
async function descend(dir: HeldDir, name: string): Promise<HeldDir> {
  await dir.makeDir(name).catch((error: unknown) => {
    if (isToolError(error)) throw error
    if (codeOf(error) !== "EEXIST") throw failed("A folder could not be made in the output directory.", error)
  })
  return dir.enter(name)
}

/**
 * Makes the folder of a call that starts at `time`: the output directory where it is not there yet, judged again
 * once it is, the folder of the domain in it, and in that a new folder under the first name that is free. A name
 * that is taken is left as it is, whatever has it.
 */
async function makeFolder(domain: string, ctx: OutputContext, time: Date): Promise<Folder> {
  const judged = await judgeOutputDir(ctx)
  const held: HeldDir[] = []
  const hold = (dir: HeldDir): HeldDir => (held.push(dir), dir)
  try {
    let dir = hold(await holdDir(judged.existing, await keptTrees(ctx)))
    for (const name of judged.missing) dir = hold(await descend(dir, name))
    const made = await judgeOutputDir(ctx)
    if (made.missing.length > 0 || made.existing.device !== dir.info.dev || made.existing.number !== dir.info.ino) {
      throw changed()
    }
    const parent = hold(await descend(dir, domain))
    const stamp = stampOf(time)
    for (let number = 1; number <= MAX_FOLDER_NUMBER; number++) {
      const name = number === 1 ? stamp : `${stamp}-${number}`
      try {
        await parent.makeDir(name)
      } catch (error) {
        if (codeOf(error) === "EEXIST") continue
        throw isToolError(error)
          ? error
          : failed("The folder of the call could not be made in the output directory.", error)
      }
      const folder = hold(await parent.enter(name))
      if (!hasMode(folder.info, DIRECTORY_MODE)) {
        // A folder that was made and may not be written in is taken away again, while it holds nothing.
        await parent.removeDir(name, folder.info).catch(noop)
        throw notAsAsked()
      }
      await Promise.all(
        held.filter((each) => each !== parent && each !== folder).map((each) => each.close().catch(noop)),
      )
      return { name, dir: folder, parent }
    }
    throw new ToolError(
      "upstream_error",
      "No name was free for the folder of the call. A call made a second later finds one.",
    )
  } catch (error) {
    await Promise.all(held.map((each) => each.close().catch(noop)))
    throw isToolError(error) ? error : failed("The output directory could not be written to.", error)
  }
}

/** The bytes of a file's content, part by part. */
async function* chunksOf(content: Content): AsyncIterable<Uint8Array> {
  if (content instanceof Uint8Array) yield content
  else yield* content
}

/** Writes all of `bytes` at the end of an open file. */
async function writeAll(handle: FileHandle, bytes: Uint8Array): Promise<void> {
  for (let done = 0; done < bytes.length;) {
    const { bytesWritten } = await handle.write(bytes, done, bytes.length - done)
    if (bytesWritten === 0) throw new Error("A write took no byte.")
    done += bytesWritten
  }
}

/**
 * Starts the writing of one call of the tool whose domain is `domain`. Nothing is made until the first file is
 * written, so a call that wrote nothing leaves no folder. `now` gives the time the folder is named by.
 */
export function startOutput(domain: string, ctx: WritingContext, now: () => Date = () => new Date()): Output {
  if (!DOMAIN.test(domain)) throw misuse("A folder is named by a tool's domain.")
  const files: Readonly<Written>[] = []
  const taken = new Set<string>([RECORD_NAME])
  /**
   * The names a file was given and could not be told to hold, each with what the look failed with: each may hold
   * its file, so none is given again.
   */
  const unsure = new Map<string, ToolError>()
  let opening: Promise<Folder> | undefined
  let folder: Folder | undefined
  let closing: Promise<void> | undefined
  /** Whether the record was asked for: nothing is written after it. */
  let recordAsked = false
  let last: Promise<unknown> = Promise.resolve()

  const live = (): void => {
    if (ctx.signal?.aborted) throw abortError(ctx.signal)
  }

  /** What the file system of the output directory does; its failure is told apart from the failure of the content. */
  const onDisk = <T>(done: Promise<T>): Promise<T> =>
    done.catch((error: unknown) => {
      throw isToolError(error) ? error : failed("A file could not be written to the output directory.", error)
    })

  const place = async (name: string, content: Content): Promise<Readonly<Written>> => {
    live()
    opening ??= makeFolder(domain, ctx, now())
    const { dir } = (folder = await opening)
    live()
    const temporary = `.${randomBytes(TEMPORARY_BYTES).toString("hex")}.part`
    const handle = await onDisk(dir.create(temporary))
    let made: BigIntStats | undefined
    try {
      made = await onDisk(handle.stat({ bigint: true }))
      if (!hasMode(made, FILE_MODE)) throw notAsAsked()
      const hash = createHash("sha256")
      let size = 0
      // What the content throws is its own failure, and reaches the tool as it is.
      for await (const chunk of chunksOf(content)) {
        live()
        await onDisk(writeAll(handle, chunk))
        hash.update(chunk)
        size += chunk.length
      }
      await onDisk(handle.sync())
      // The last look before the file has its name: a call that was cancelled names no file.
      live()
      await dir.name(temporary, name, made).catch((error: unknown) => {
        if (error instanceof GivenUnsure) {
          unsure.set(name, error.reason)
          throw error.reason
        }
        if (isToolError(error)) throw error
        const code = codeOf(error)
        if (code === "EEXIST") throw nameTaken()
        if (code === "ENOTSUP" || code === "EOPNOTSUPP" || code === "EPERM") throw noLinks(error)
        throw failed("A file could not be written to the output directory.", error)
      })
      return Object.freeze({ name, size_bytes: size, sha256: hash.digest("hex") })
    } finally {
      // The temporary name goes while its file is still open, so that no other file can come to be taken for it.
      if (made !== undefined) await dir.remove(temporary, made).catch(noop)
      await handle.close().catch(noop)
    }
  }

  const end = async (): Promise<void> => {
    await last
    const made = await opening?.catch(() => undefined)
    if (made === undefined) return
    // A folder in which a file may be is kept, also where none is known to be.
    if (files.length === 0 && unsure.size === 0) {
      await made.parent.removeDir(made.name, made.dir.info).catch(noop)
    }
    await Promise.all([made.dir.close().catch(noop), made.parent.close().catch(noop)])
  }

  return {
    get folder() {
      return files.length > 0 || unsure.size > 0 ? folder?.dir.path : undefined
    },
    get files() {
      return Object.freeze([...files])
    },
    write(name, content) {
      if (closing) return refused(misuse("A call that ended its writing writes no more."))
      if (recordAsked) return refused(misuse("A call writes no file after its record."))
      if (!FILE_NAME.test(name)) return refused(misuse("A file's name is lowercase letters, digits, -, _ and ."))
      if (taken.has(name)) return refused(misuse("A call gives each of its files a name of its own."))
      if (taken.size > MAX_FILES_WRITTEN) return refused(misuse(`A call writes at most ${MAX_FILES_WRITTEN} files.`))
      taken.add(name)
      // One file at a time: a folder is made once, and a failure is the failure of the file it came from.
      const written = last.then(async () => {
        const file = await place(name, content)
        files.push(file)
        return file
      })
      // A write that failed before its file had a name wrote none, so the name is free again for the call.
      last = written.catch(() => void (unsure.has(name) || taken.delete(name)))
      return written
    },
    writeRecord(make) {
      if (closing) return refused(misuse("A call that ended its writing writes no more."))
      if (recordAsked) return refused(misuse("A call has one record."))
      recordAsked = true
      const written = last.then(async () => {
        // A folder in which a file may be that the call cannot name is not whole, so no record says it is.
        if (unsure.size > 0) throw unsure.values().next().value
        if (files.length === 0) throw misuse("A call that wrote no file has no record.")
        return place(RECORD_NAME, await make(Object.freeze([...files])))
      })
      last = written.catch(noop)
      return written
    },
    close() {
      closing ??= end()
      return closing
    },
  }
}
