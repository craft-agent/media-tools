import type { BigIntStats } from "node:fs"
import { basename } from "node:path"
import { ToolError, isAbortError, isToolError } from "../errors"
import { abortError } from "../exec"
import { hashOpen } from "../hash"
import type { JudgedFile } from "../judged"
import { unread } from "../reach"
import { MAX_SOURCES, type RecordSource, type SourceRef } from "../record/form"
import { codeOf } from "./held"

/**
 * The sources of a call that writes: each file the call read to make what it wrote, hashed from the open file a
 * tool judged and told again when the record is made. "Files" in `docs/conventions.md`.
 */

/** What tells that an open file is still the bytes that were read: its size and its times. */
type Seen = { size: bigint; modified: bigint; changed: bigint }

/** A source that was hashed, with what it was then. */
type Watched = { file: JudgedFile; seen: Seen }

/** The sources of one call. */
export type Sources = {
  /**
   * Takes a file the call reads as a source, and gives its place among the sources. The file is hashed whole
   * from its open file, and is held to be what it was when it was opened: one that changed since fails as
   * `stale`. One file has one place, however often and through however many opens it is taken. The sources are
   * taken one at a time, in the order they were asked for, so a call that asks in one order names them in one.
   *
   * `time` stops the hashing between two reads when it aborts: the source is then not taken, the promise
   * rejects with the signal's cancellation, and the file may be asked for again. A file that is asked for again
   * while it is being taken is the same asking, with the time the first one gave. Any other failure is the
   * call's, and no record is made after it: a source that was refused, one that could not be read, and one whose
   * time passed once the record was asked for. A source that is refused while the record is already being
   * written is refused all the same, and does not unmake the record.
   */
  take(file: JudgedFile, time?: AbortSignal): Promise<Readonly<SourceRef>>
  /**
   * Takes no more: the record is asked for and names the sources the call has, or the call's writing has ended.
   * What is being taken goes on.
   */
  seal(): void
  /**
   * The sources as a record names them, once each that was being taken is. Fails with what failed a source,
   * where one failed by the time they are given, and as `stale` where a source is no longer what was hashed.
   */
  held(): Promise<RecordSource[]>
  /** Stops what is being taken, when the call ends, and waits for it. */
  end(): Promise<void>
}

/** What a settled promise is answered with, where its failure is someone else's to take. */
function noop(): void {}

/** What is kept of a file to tell whether it changed. */
function seenOf(info: BigIntStats): Seen {
  return { size: info.size, modified: info.mtimeNs, changed: info.ctimeNs }
}

/** Whether a file was the same both times it was looked at: as long, and neither written nor changed since. */
function sameSeen(a: Seen, b: Seen): boolean {
  return a.size === b.size && a.modified === b.modified && a.changed === b.changed
}

/** A use of the sources that is a mistake of the tool, never of a caller. */
function misuse(message: string): ToolError {
  return new ToolError("internal_error", message)
}

/** The failure of a call one of whose sources is no longer what it was when it was opened. */
function changedSource(): ToolError {
  return new ToolError("stale", "A source changed while the call ran, so the call wrote no record of it.")
}

/** What a look at an open source, or a read of it, failed with: a file the tool closed is the tool's mistake. */
function refusal(error: unknown): ToolError {
  return codeOf(error) === "EBADF" ? misuse("A source stays open until the record of the call is written.") : unread()
}

/** What an open source is now. */
async function seen(file: JudgedFile): Promise<Seen> {
  return seenOf(
    await file.handle.stat({ bigint: true }).catch((error: unknown) => {
      throw refusal(error)
    }),
  )
}

/** Starts the sources of one call, which `signal` cancels. */
export function startSources(signal?: AbortSignal): Sources {
  const sources: RecordSource[] = []
  const watched: Watched[] = []
  /** Each file that is being taken, or was, by which file it is, with the place it gets. */
  const taking = new Map<string, Promise<Readonly<SourceRef>>>()
  /** What first failed a source: no record is made after it. */
  let failure: { error: unknown } | undefined
  let sealed = false
  let ended = false
  let last: Promise<unknown> = Promise.resolve()

  /** Throws where the call was cancelled, or has ended: it takes no source then. */
  const live = (): void => {
    if (signal?.aborted) throw abortError(signal)
    if (ended) throw misuse("A call that ended its writing takes no source.")
  }

  /** Refuses a source. The refusal is the call's failure from then on, and is answered here if nowhere else. */
  const refuse = (error: ToolError): Promise<never> => {
    failure ??= { error }
    const refused = Promise.reject(error)
    refused.catch(noop)
    return refused
  }

  /** Hashes a source from its open file and holds it to what it was when it was opened. */
  const take = async (key: string, file: JudgedFile, time: AbortSignal | undefined): Promise<Readonly<SourceRef>> => {
    const opened = seenOf(file.info)
    /** What the taking ended with where its time stopped it, which is no failure of the call. */
    let stopped: Error | undefined
    try {
      const hashed = await hashOpen(file.handle, {
        stop(read) {
          live()
          // A file that has more bytes than when it was opened has changed, and one that grows may never end.
          if (BigInt(read) > opened.size) throw changedSource()
          if (time?.aborted !== true) return false
          // Once the record is asked for, a source that is not taken is the record's failure.
          if (sealed) throw misuse("A call takes its sources before its record: the time of one passed after it.")
          taking.delete(key)
          stopped = abortError(time)
          return true
        },
      }).catch((error: unknown) => {
        throw isToolError(error) || isAbortError(error) ? error : refusal(error)
      })
      if (hashed === undefined) throw stopped
      const after = await seen(file)
      live()
      if (!sameSeen(opened, after) || after.size !== BigInt(hashed.size_bytes)) throw changedSource()
      watched.push({ file, seen: after })
      const named = { name: basename(file.path), size_bytes: hashed.size_bytes, sha256: hashed.sha256 }
      return Object.freeze({ source: sources.push(named) - 1 })
    } catch (error) {
      // A call that was cancelled gives its cancellation, whatever a read failed with in the same moment.
      const failed = signal?.aborted ? abortError(signal) : error
      if (failed !== stopped) failure ??= { error: failed }
      throw failed
    }
  }

  return {
    take(file, time) {
      const key = `${file.info.dev}:${file.info.ino}`
      const known = taking.get(key)
      if (known !== undefined) return known
      if (ended) return refuse(misuse("A call that ended its writing takes no source."))
      if (sealed) return refuse(misuse("A call takes no source once its record is asked for, or its writing ended."))
      if (taking.size >= MAX_SOURCES) return refuse(misuse(`A call has at most ${MAX_SOURCES} sources.`))
      const taken = last.then(() => take(key, file, time))
      taking.set(key, taken)
      last = taken.catch(noop)
      return taken
    },

    seal() {
      sealed = true
    },

    async held() {
      /** Throws where the call was cancelled, or a source of it failed: asked before the sources are told, and after. */
      const whole = (): void => {
        if (signal?.aborted) throw abortError(signal)
        if (failure !== undefined) throw failure.error
      }
      await Promise.allSettled([...taking.values()])
      whole()
      try {
        for (const each of watched) {
          if (!sameSeen(await seen(each.file), each.seen)) throw changedSource()
        }
      } catch (error) {
        // A call that was cancelled gives its cancellation, whatever a look failed with or found in the same moment.
        throw signal?.aborted ? abortError(signal) : error
      }
      // A source the call was refused while the others were told is one the record would lack as well.
      whole()
      return sources.map((source) => ({ ...source }))
    },

    async end() {
      ended = true
      await Promise.allSettled([...taking.values()])
    },
  }
}
