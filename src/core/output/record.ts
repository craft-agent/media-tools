import { join } from "node:path"
import { ToolError, isAbortError, isToolError, type JsonValue } from "../errors"
import { abortError } from "../exec"
import type { JudgedFile } from "../judged"
import {
  MAX_RECORD_BYTES,
  RECORD_VERSION,
  readRecord,
  type MediaRecord,
  type RecordNotDone,
  type RecordProblem,
  type RecordSource,
  type SourceRef,
} from "../record/form"
import type { ToolContext } from "../tool"
import { RECORD_NAME, startOutput, type Content, type Written } from "./folder"
import { startSources } from "./sources"
import { domainOf, type Recorded } from "./writer"

/**
 * The one way a tool writes: the files of a call into its folder, and the record of the call last. "Files" in
 * `docs/conventions.md` says what a record holds. Every tool that writes goes through here, and none writes a
 * file or a record of its own.
 */

/** The most problems of a record that is not in its form which the failure carries. */
const MAX_PROBLEMS_TOLD = 10

/** What the failure of a call says of what it left, where no record of it was confirmed, and where one was. */
const LEFT = "What the call had written stays in its folder, and no record of it was confirmed there."
const LEFT_RECORDED = "What the call wrote stays in its folder, with its record."

/** What a tool states of a call, beside the sources and the files the recording already knows. */
export type Statement = {
  /**
   * The arguments as executed, with defaults filled in. A path among them stands as the source it names, as
   * `source` gave it, or as `{ file: name }` for a file the call wrote: never as a path. Whatever else the
   * caller gave stands as it was given.
   */
  arguments: Record<string, JsonValue>
  /** The programs the call ran, each with its version. */
  programs: readonly { name: string; version: string }[]
  /** What the tool took of what it wrote, each with its method: numbers, and words of its own that hold no `/`. */
  measures?: Record<string, JsonValue>
  /** What was tried and failed, and what was not tried: each as `notDoneOf` gives an entry of the result. */
  failed?: readonly RecordNotDone[]
  not_run?: readonly RecordNotDone[]
}

/** The writing of one call, with the record it ends in. */
export type Recording = {
  /** The call's folder by its real path; undefined until a file of the call has its name there, or may have. */
  readonly folder: string | undefined
  /** The files written so far. */
  readonly files: readonly Readonly<Written>[]
  /** Whether the record of the call is written. */
  readonly recorded: boolean
  /**
   * Takes a file the call reads as a source of what it writes, and gives its place among the sources. A tool
   * takes a source before it hands the file to a program, and keeps the file open until the record is written.
   * `time` stops the hashing when it aborts: the source is then not taken, and the promise rejects with the
   * signal's cancellation. Any other failure is the call's: no record is written after it.
   */
  source(file: JudgedFile, time?: AbortSignal): Promise<Readonly<SourceRef>>
  /** Writes a file of the call, whole and under a name nothing had. */
  write(name: string, content: Content): Promise<Readonly<Written>>
  /**
   * Writes the record, last, and gives what a result gives of the call. The record names the files the call
   * wrote and the sources it took, once every write and every source before it has ended. A call has one
   * record: once it is asked for, the call takes no source and writes no file, and a record that could not be
   * written is not asked for again.
   */
  finish(statement: Statement): Promise<Recorded>
  /**
   * Ends the call's writing, however the call ended, once: from the moment it is asked for, the call takes no
   * source, writes no file and asks for no record. A record that was asked for before is waited for. A folder
   * that holds no file is removed again.
   */
  close(): Promise<void>
}

/** The parts of a call's context a recording reads. */
export type RecordingContext = Pick<ToolContext, "ownDir" | "options" | "grants" | "runtime" | "signal">

/** What a settled promise is answered with, where its failure is someone else's to take. */
function noop(): void {}

/** A use of the recording that is a mistake of the tool, never of a caller. */
function misuse(message: string): ToolError {
  return new ToolError("internal_error", message)
}

/** A use that is refused at once. The refusal is answered here as well, so one nobody waits for fails nothing else. */
function refused(error: ToolError): Promise<never> {
  const rejected = Promise.reject(error)
  rejected.catch(noop)
  return rejected
}

/**
 * What a record lists of an entry of a result's `failed` or `not_run`: what it was and why, and where the entry
 * gives them which one, the program and what its build lacks. The sentence a result gives beside them is left to
 * the result.
 */
export function notDoneOf(entry: RecordNotDone & { detail?: string }): RecordNotDone {
  return {
    what: entry.what,
    reason: entry.reason,
    ...(entry.index === undefined ? {} : { index: entry.index }),
    ...(entry.program === undefined ? {} : { program: entry.program }),
    ...(entry.lacks === undefined ? {} : { lacks: [...entry.lacks] }),
  }
}

/** The failure of a record a tool stated that is not in the record's form, with what is wrong with it. */
function formless(problems: readonly RecordProblem[]): ToolError {
  return new ToolError("internal_error", "A tool stated a record that is not in the record's form.", {
    details: { problems: problems.slice(0, MAX_PROBLEMS_TOLD) },
  })
}

/**
 * The bytes of a record: JSON with two spaces to a level and a line's end after it. What a tool stated is held
 * to the form before it is written out, and the bytes are read back before they are given: they hold what the
 * tool stated and nothing else, or the call has no record. So nothing JSON cannot hold is lost in the writing,
 * and what a call writes is what a read finds well formed.
 */
function recordBytes(stated: MediaRecord): Uint8Array {
  const before = readRecord(stated)
  if ("problems" in before) throw formless(before.problems)
  const text = `${JSON.stringify(stated, null, 2)}\n`
  const bytes = new TextEncoder().encode(text)
  if (bytes.length > MAX_RECORD_BYTES) throw misuse(`A record takes at most ${MAX_RECORD_BYTES} bytes.`)
  const after = readRecord(JSON.parse(text))
  if ("problems" in after) throw formless(after.problems)
  // Both are read into the form the same way, so they are written alike where they hold the same.
  if (JSON.stringify(before.record) !== JSON.stringify(after.record)) {
    throw misuse("A tool stated a record that is another one once it is written: it holds what JSON does not keep.")
  }
  return bytes
}

/**
 * Starts the writing of one call of the tool `tool`. The call's sources and files are taken as they come, and
 * `finish` writes the record of them. Nothing is made until the first file is written.
 */
export function startRecording(tool: string, ctx: RecordingContext, now?: () => Date): Recording {
  const version = ctx.runtime?.version
  if (version === undefined || version === "") {
    throw misuse("A record names the package's version, which the entry point gives a call.")
  }
  const output = startOutput(domainOf(tool), ctx, now)
  const sources = startSources(ctx.signal)
  /** The record once it is asked for: written, or failed. */
  let finishing: Promise<Recorded> | undefined
  let recorded = false
  let closing: Promise<void> | undefined

  /** The record of the call: what the tool states, with what the recording knows of its sources and files. */
  const stated = (statement: Statement, taken: RecordSource[], files: readonly Readonly<Written>[]): MediaRecord => ({
    record_version: RECORD_VERSION,
    tool,
    package_version: version,
    arguments: statement.arguments,
    sources: taken,
    files: files.map((file) => ({ ...file })),
    programs: statement.programs.map(({ name, version: built }) => ({ name, version: built })),
    measures: statement.measures ?? {},
    failed: [...(statement.failed ?? [])],
    not_run: [...(statement.not_run ?? [])],
  })

  /** Writes the record, and gives what a result gives of the call. */
  const record = async (statement: Statement): Promise<Recorded> => {
    const written = await output.writeRecord(async (files) =>
      recordBytes(stated(statement, await sources.held(), files)),
    )
    recorded = true
    const folder = output.folder!
    return {
      folder,
      record: join(folder, RECORD_NAME),
      record_sha256: written.sha256,
      files: output.files.map((file) => ({
        name: file.name,
        path: join(folder, file.name),
        size_bytes: file.size_bytes,
        sha256: file.sha256,
      })),
    }
  }

  return {
    get folder() {
      return output.folder
    },
    get files() {
      return output.files
    },
    get recorded() {
      return recorded
    },
    source(file, time) {
      // A source the call already has is still given, as the sources give it.
      return sources.take(file, time)
    },
    write(name, content) {
      if (closing) return refused(misuse("A call that ended its writing writes no more."))
      return output.write(name, content)
    },

    finish(statement) {
      if (closing) return refused(misuse("A call that ended its writing writes no record."))
      if (finishing) return refused(misuse("A call has one record."))
      // From here on the call takes no source: the record names those it has.
      sources.seal()
      finishing = record(statement)
      // A record nobody waits for fails nothing else: its failure is the one `finish` gave.
      finishing.catch(noop)
      return finishing
    },

    close() {
      if (closing === undefined) {
        // No source is taken from here on. One that is being taken for a record that was asked for goes on.
        sources.seal()
        closing = (finishing ?? Promise.resolve())
          .catch(noop)
          .then(() => sources.end())
          .then(() => output.close())
      }
      return closing
    },
  }
}

/**
 * The failure of a call as it reaches the caller. A call that was cancelled gives its cancellation, whatever
 * failed in the same moment. A stop that is not the call's cancellation is none: a tool let the time of a step
 * end the call, which is its mistake. A failure a tool tells that left files names their folder, so they are
 * not lost. Anything else is a mistake nobody told of, and stays as it is for the entry point to treat as one.
 */
function leftIn(recording: Recording, ctx: RecordingContext, error: unknown): unknown {
  if (ctx.signal?.aborted) return abortError(ctx.signal)
  const told = isAbortError(error)
    ? new ToolError("internal_error", "A step of the call was stopped, and the tool gave no account of it.", {
        cause: error,
      })
    : error
  const { folder } = recording
  if (folder === undefined || !isToolError(told)) return told
  return new ToolError(told.code, `${told.message} ${recording.recorded ? LEFT_RECORDED : LEFT}`, {
    cause: error,
    details: { ...told.details, folder },
  })
}

/**
 * Runs the writing of one call of the tool `tool`: gives what `write` makes of it, and ends it however the call
 * ended. A call that wrote a file ends in its record, or fails: one that fails leaves its files with no record,
 * and a failure a tool tells names their folder in its details, so what the call left is not lost and nothing
 * presents it as made.
 */
export async function writeRecorded<Result>(
  tool: string,
  ctx: RecordingContext,
  write: (recording: Recording) => Promise<Result>,
  now?: () => Date,
): Promise<Result> {
  // A call that was cancelled before it wrote starts no writing, and gives its cancellation.
  if (ctx.signal?.aborted) throw abortError(ctx.signal)
  const recording = startRecording(tool, ctx, now)
  try {
    const result = await write(recording)
    // What the call left is told once its writing has ended: a folder that held no file is gone by then.
    await recording.close()
    if (recording.folder !== undefined && !recording.recorded) {
      throw misuse("A call that wrote a file ends in its record, and this one ended without it.")
    }
    // A call that was cancelled gives no result, whatever it had made by then.
    if (ctx.signal?.aborted) throw abortError(ctx.signal)
    return result
  } catch (error) {
    await recording.close()
    throw leftIn(recording, ctx, error)
  }
}
