import { z } from "zod"
import { cut } from "../describe"
import type { JsonValue } from "../errors"
import { FILE_NAME, MAX_FILES_WRITTEN, RECORD_NAME } from "../output/folder"
import { MAX_TOOL_ID_LENGTH, TOOL_ID_PATTERN } from "../tool"
import { isVersion } from "../version"

/**
 * The form of a record, the statement a tool writes last beside the files of a call: "Files" in
 * `docs/conventions.md`. A record says which bytes were made from which, by which arguments and programs.
 *
 * Outside its arguments a record has no place for a path: a file stands by its own name, and what a tool states
 * of its own holds no `/` and no `\`, without which a text says nothing of where a file lay. Its arguments are
 * the caller's, with each path among them given as a source or a file by the tool that wrote the record.
 */

/** The version of the form a record has. */
export const RECORD_VERSION = 1

/** The most bytes a record takes. */
export const MAX_RECORD_BYTES = 1_048_576

/** The most sources a record names: a call reads no more files. */
export const MAX_SOURCES = 100

/** The most characters of a source's name: a file's own name, which no file system makes longer. */
export const MAX_SOURCE_NAME_LENGTH = 255

/** How deep a record nests at most, the record itself counted as 1: no tool states a deeper value. */
export const MAX_RECORD_DEPTH = 32

/** The most values a record holds, each text, number, list and object counted: no tool states more. */
export const MAX_RECORD_VALUES = 20_000

/** The most problems a read gives of a value that is no record, and the most characters of each part of one. */
export const MAX_PROBLEMS = 100
const MAX_PROBLEM_LENGTH = 200

/** The SHA-256 of a file's bytes, in lowercase hexadecimal. */
export const SHA256 = /^[0-9a-f]{64}$/

/** A word a tool names a step, a reason or a program by: `time_limit`, `rsvg-convert`. */
const WORD = /^[a-z][a-z0-9_-]{0,63}$/

/** What separates the names of a path, on one system or another: a text without either leads nowhere. */
const SEPARATORS = /[/\\]/

/** What is said of a text a tool states that holds one. */
const PLACED = "A text a tool states holds no / and no \\."

/** A key no record has: a reader that took it for an object's own would lose it. */
const NO_KEY = "__proto__"

/** A file's hash, as a record states it. */
const sha256 = z.string().regex(SHA256)

/** A file's size: a count of bytes. */
const sizeBytes = z.int().min(0)

/** A step, a reason or a program, named by a word. */
const word = z.string().regex(WORD)

/** The version of the package or of a program, as a record states it. */
const version = z.string().refine(isVersion, "A version is one word that holds no / and no \\.")

/** A text a tool states of its own: it names no directory. */
const placeless = z.string().refine((text) => !SEPARATORS.test(text), PLACED)

/**
 * A source of a call: a file's own name, without its directory, with the size and the hash of its bytes. The
 * name is the one the file had where the call ran, where a name can hold anything but a `/`.
 */
const recordSource = z.strictObject({
  name: z
    .string()
    .min(1)
    .max(MAX_SOURCE_NAME_LENGTH)
    .refine(
      (name) => !name.includes("/") && !name.includes("\0") && name !== "." && name !== "..",
      "A source is named by a file's own name, without its directory.",
    ),
  size_bytes: sizeBytes,
  sha256,
})

/** A file a call wrote: its name in the record's folder, with the size and the hash of its bytes. */
const recordFile = z.strictObject({
  name: z
    .string()
    .regex(FILE_NAME)
    .refine((name) => name !== RECORD_NAME, "The record is no file of the call."),
  size_bytes: sizeBytes,
  sha256,
})

/**
 * What failed or did not run: what it was and why, each by a word, and where they apply which one of several,
 * the program that was needed and what its build lacks. An entry has no place for a sentence: the one a result
 * gives beside these is for the person who reads the result, and can hold what a program printed.
 */
const notDone = z.strictObject({
  what: word,
  reason: word,
  index: z.int().min(0).optional(),
  program: word.optional(),
  lacks: z.array(placeless).optional(),
})

/** A record of version 1. */
const recordForm = z
  .strictObject({
    record_version: z.literal(RECORD_VERSION),
    tool: z.string().max(MAX_TOOL_ID_LENGTH).regex(TOOL_ID_PATTERN),
    package_version: version,
    /**
     * As executed, with defaults filled in. A path stands as `{ source: n }`, by its place in `sources`, or as
     * `{ file: name }`, by its name in `files`; whatever else a caller gave stands as it was given.
     */
    arguments: z.record(z.string(), z.json()),
    sources: z.array(recordSource).max(MAX_SOURCES),
    files: z.array(recordFile).min(1).max(MAX_FILES_WRITTEN),
    programs: z.array(z.strictObject({ name: word, version })),
    /** What the tool took of what it wrote, each with its method. */
    measures: z.record(z.string(), z.json()),
    failed: z.array(notDone),
    not_run: z.array(notDone),
  })
  .superRefine((record, issues) => {
    const names = new Set<string>()
    record.files.forEach(({ name }, at) => {
      if (names.has(name)) {
        issues.addIssue({ code: "custom", path: ["files", at, "name"], message: "Two files have one name." })
      }
      names.add(name)
    })
    let told = 0
    for (const at of placesIn(record.measures as JsonValue, ["measures"])) {
      issues.addIssue({ code: "custom", path: at, message: PLACED })
      if (++told === MAX_PROBLEMS) break
    }
  })

/** A record, as a tool writes one and a read finds one well formed. */
export type MediaRecord = z.infer<typeof recordForm>

/** A source, as a record names it. */
export type RecordSource = z.infer<typeof recordSource>

/** A file, as a record names it. */
export type RecordFile = z.infer<typeof recordFile>

/** What failed or did not run, as a record lists it. */
export type RecordNotDone = z.infer<typeof notDone>

/** A source in the arguments of a record: its place among the record's `sources`, from 0. */
export type SourceRef = { source: number }

/** A file in the arguments of a record: its name among the record's `files`. */
export type FileRef = { file: string }

/** What is wrong with a value that is no record: where, by the keys that lead there, and what. */
export type RecordProblem = { at: string; problem: string }

/** Where a value holds a text or a key that names a directory, each by the keys that lead there. */
function* placesIn(value: JsonValue, at: (string | number)[]): Iterable<(string | number)[]> {
  if (typeof value === "string" && SEPARATORS.test(value)) yield at
  if (typeof value !== "object" || value === null) return
  for (const [key, entry] of Array.isArray(value) ? value.entries() : Object.entries(value)) {
    if (typeof key === "string" && SEPARATORS.test(key)) yield [...at, key]
    yield* placesIn(entry, [...at, key])
  }
}

/** The one problem of a value that is no record as a whole. */
function whole(problem: string): RecordProblem[] {
  return [{ at: "", problem }]
}

/**
 * A text of any length in the few words a problem is told in. No more of it is looked at than that takes: a key
 * of a record is someone else's text, and one of nearly a megabyte is told a hundred times over.
 */
function brief(text: string): string {
  return cut(text.length > 2 * MAX_PROBLEM_LENGTH ? text.slice(0, 2 * MAX_PROBLEM_LENGTH) : text, MAX_PROBLEM_LENGTH)
}

/**
 * Looks a value through before it is read as a record, by a loop and no recursion. A value that nests deeper or
 * holds more values than a record does, or names something `__proto__`, is none, and is told here: what reads a
 * record afterwards walks it by recursion and answers for every value, and gets no more than this lets through.
 */
function unreadable(value: unknown): RecordProblem[] | undefined {
  const pending: { value: unknown; at: readonly PropertyKey[] }[] = [{ value, at: [] }]
  let values = 1
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const { value: here, at } = next
    const depth = at.length + 1
    if (typeof here !== "object" || here === null) continue
    if (depth > MAX_RECORD_DEPTH) {
      return whole(`The record nests deeper than a record does, which is ${MAX_RECORD_DEPTH} levels.`)
    }
    const list = Array.isArray(here)
    const holds = list ? here.length : Object.keys(here).length
    // Counted before any of it is walked, so a list or an object of any width is given up at once.
    if ((values += holds) > MAX_RECORD_VALUES) {
      return whole(`The record holds more values than a record does, which is ${MAX_RECORD_VALUES}.`)
    }
    for (const key of list ? here.keys() : Object.keys(here)) {
      if (key === NO_KEY) return [{ at: whereOf(at), problem: `A record names nothing ${NO_KEY}.` }]
      pending.push({ value: (here as Record<PropertyKey, unknown>)[key], at: [...at, key] })
    }
  }
  return undefined
}

/**
 * Where a problem lies, by the keys that lead there, in no more characters than a problem takes. Each key is cut
 * before they are joined and the whole after it, so a place that is longer shows that it was cut.
 */
function whereOf(path: readonly PropertyKey[]): string {
  return brief(path.map((key) => brief(String(key))).join("."))
}

/**
 * Reads a value as a record: the record where the value is in the form, else what is wrong with it, by its
 * first problems. The value is read as data, whoever wrote it, and whatever it is it is answered, never thrown
 * on.
 */
export function readRecord(value: unknown): { record: MediaRecord } | { problems: RecordProblem[] } {
  try {
    const early = unreadable(value)
    if (early !== undefined) return { problems: early }
    const read = recordForm.safeParse(value)
    if (read.success) return { record: read.data }
    return {
      problems: read.error.issues.slice(0, MAX_PROBLEMS).map((issue) => ({
        at: whereOf(issue.path),
        problem: brief(issue.message),
      })),
    }
  } catch {
    // What the reading itself could not get through is no record either.
    return { problems: whole("The record could not be read as a record.") }
  }
}
