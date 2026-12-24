import type { BigIntStats } from "node:fs"
import type { FileHandle } from "node:fs/promises"
import { cut } from "../describe"
import { isAbortError, isToolError } from "../errors"
import { hashOpen, type Hashed } from "../hash"
import type { JudgedFile } from "../judged"
import { RECORD_NAME } from "../output/folder"
import { folded } from "../paths"
import type { ReachedFolder } from "../reach-folder"
import { MAX_EXCERPT_LENGTH, capped, type Cut } from "../result"
import { MAX_RECORD_BYTES, readRecord, type MediaRecord, type RecordProblem } from "./form"
import type {
  FileSaid,
  GivenSaid,
  RecordFailed,
  RecordNotRun,
  RecordReadOutput,
  RecordSaid,
  SourceSaid,
  UnnamedSaid,
} from "./schemas"

/**
 * The parts of a verification: what a folder holds under the record's name, each file the record names, the
 * names it does not name, and the files a caller names, each held against the record. "Verifying a record hashes
 * and compares, and nothing more" in `docs/conventions.md`. The record is read as data, whoever wrote it, and so
 * is every name.
 */

/** What a name holds, by its device and its number there. */
type Identity = Pick<BigIntStats, "dev" | "ino">

/** What a verification goes by: the call's cap on its lists, and whether its time has passed. */
export type How = {
  limit: number
  counts: Cut
  /** The seconds the call has. */
  seconds: number
  /** Whether the call's time has passed. A call that was cancelled throws. */
  late(): boolean
  failed: RecordFailed[]
  notRun: RecordNotRun[]
  /**
   * What the read found under each name the record gives, the record's own among them: by the name as a volume
   * that folds case and form takes it, with the name as the record spells it. A name the folder lists in
   * another spelling is told by them to be what one of these names holds, or something else.
   */
  found: Map<string, { name: string; is: Identity }>
}

/** What a failure to tidy up is answered with: it fails no call. */
function noop(): void {}

/** Other people's text, as a result carries it. */
function excerpt(text: string): string {
  return cut(text, MAX_EXCERPT_LENGTH)
}

/** The whole of one problem: the record itself is not what a record is. */
function whole(problem: string): RecordProblem[] {
  return [{ at: "", problem }]
}

/**
 * A size as a result gives it; none where it is not known, or where the system tells one that is no whole number
 * a result can hold.
 */
function sizeSaid(size: bigint | number | undefined): Pick<FileSaid, "size_bytes"> {
  const bytes = Number(size)
  return Number.isSafeInteger(bytes) ? { size_bytes: bytes } : {}
}

/** The sentence of a part that was not done: the call's time passed before `what`. */
function timePassed(how: How, what: string): string {
  return `The call's time of ${how.seconds} seconds passed before ${what}.`
}

/**
 * Hashes an open file, within the call's time: the hash; "late" where the time passed before the file was read
 * to its end; "unread" where the system refused a read. A call that was cancelled throws. With `most`, the
 * reading stops at a file that is found to hold more bytes than that, which is "over" whatever the time did: a
 * file that has more than it may is another one already, and one that grows may never end. With `keep`, the
 * bytes of a file that has at most that many are given with its hash.
 */
function hashed(handle: FileHandle, how: How, bounds: { most: number }): Promise<Hashed | "late" | "over" | "unread">
function hashed(handle: FileHandle, how: How, bounds?: { keep?: number }): Promise<Hashed | "late" | "unread">
async function hashed(
  handle: FileHandle,
  how: How,
  bounds: { keep?: number; most?: number } = {},
): Promise<Hashed | "late" | "over" | "unread"> {
  const { keep, most } = bounds
  let over = false
  try {
    const read = await hashOpen(handle, {
      stop: (bytes) => (over = most !== undefined && bytes > most) || how.late(),
      ...(keep === undefined ? {} : { keep }),
    })
    return read ?? (over ? "over" : "late")
  } catch (error) {
    if (isAbortError(error)) throw error
    return "unread"
  }
}

/** What the bytes of a record are read as: the record, or what is wrong with them. */
function readBytes(bytes: Uint8Array | undefined): { record: MediaRecord } | { problems: RecordProblem[] } {
  if (bytes === undefined) {
    return { problems: whole(`The record has more bytes than a record takes, which is ${MAX_RECORD_BYTES}.`) }
  }
  let text: string
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    return { problems: whole("The record is no text in UTF-8.") }
  }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return { problems: whole("The record is no JSON.") }
  }
  return readRecord(value)
}

/** What the folder holds under the record's name, and the record where it is well formed. */
async function recordIn(
  folder: ReachedFolder,
  pin: string | undefined,
  how: How,
): Promise<{ said: RecordSaid; record?: MediaRecord }> {
  // Nothing is looked at once the call's time has passed, so a folder is not said to hold no record unseen.
  if (how.late()) return { said: { state: "not_reached" } }
  const entry = await folder.open(RECORD_NAME)
  if (entry.kind === "absent") return { said: { state: "absent" } }
  if (entry.kind === "unread") return { said: { state: "unread" } }
  how.found.set(folded(RECORD_NAME), { name: RECORD_NAME, is: entry.info })
  if (entry.kind !== "file") return { said: { state: "not_a_file", kind: entry.kind } }
  try {
    const read = await hashed(entry.handle, how, { keep: MAX_RECORD_BYTES })
    if (read === "unread") return { said: { state: "unread" } }
    if (read === "late") return { said: { state: "not_reached" } }
    const told = {
      size_bytes: read.size_bytes,
      sha256: read.sha256,
      ...(pin === undefined ? {} : { pinned: pin === read.sha256 ? ("same" as const) : ("other" as const) }),
    }
    const parsed = readBytes(read.bytes)
    if ("record" in parsed) return { said: { state: "well_formed", ...told }, record: parsed.record }
    const problems = parsed.problems.map(({ at, problem }) => ({ at: excerpt(at), problem: excerpt(problem) }))
    return {
      said: {
        state: "malformed",
        ...told,
        problem_count: problems.length,
        problems: capped(problems, how.limit, "problems", how.counts),
      },
    }
  } finally {
    await entry.handle.close().catch(noop)
  }
}

/**
 * What the folder holds under the record's name, and the record where it is well formed. A record that was not
 * read to its end is listed: as failed where it could not be read, and as not run where the time passed first.
 */
export async function readTheRecord(
  folder: ReachedFolder,
  pin: string | undefined,
  how: How,
): Promise<{ said: RecordSaid; record?: MediaRecord }> {
  const read = await recordIn(folder, pin, how)
  if (read.said.state === "unread") {
    how.failed.push({
      what: "record",
      reason: "unread",
      detail: "The record could not be opened, or not read to its end.",
    })
  }
  if (read.said.state === "not_reached") {
    how.notRun.push({
      what: "record",
      reason: "time_limit",
      detail: timePassed(how, "the record was read to its end"),
    })
  }
  return read
}

/** What a file the record names is found to be. */
async function fileSaid(folder: ReachedFolder, named: MediaRecord["files"][number], how: How): Promise<FileSaid> {
  const { name } = named
  if (how.late()) return { name, state: "not_reached" }
  const entry = await folder.open(name)
  if (entry.kind === "absent") return { name, state: "missing" }
  if (entry.kind === "unread") return { name, state: "unread" }
  how.found.set(folded(name), { name, is: entry.info })
  if (entry.kind !== "file") return { name, state: "differ", differs_in: "kind", kind: entry.kind }
  /** The file is not as long as the record says: by `size`, where that was found out and a result can hold it. */
  const otherSize = (size?: bigint | number): FileSaid => ({
    name,
    state: "differ",
    differs_in: "size",
    ...sizeSaid(size),
  })
  try {
    // A size first, and the bytes where the sizes are equal.
    if (entry.info.size !== BigInt(named.size_bytes)) return otherSize(entry.info.size)
    const read = await hashed(entry.handle, how, { most: named.size_bytes })
    if (read === "unread") return { name, state: "unread" }
    if (read === "late") return { name, state: "not_reached" }
    // A file that came to another length while it was read differs in its size. One that was read to its end is
    // as long as was read. One that has more than the record names was not read to its end, so how long it is
    // was not found out.
    if (read === "over") return otherSize()
    if (read.size_bytes !== named.size_bytes) return otherSize(read.size_bytes)
    return read.sha256 === named.sha256 ? { name, state: "match" } : { name, state: "differ", differs_in: "bytes" }
  } finally {
    await entry.handle.close().catch(noop)
  }
}

/** Counts the entries of a list that are in `state`. */
function countOf<Said extends { state: string }>(list: readonly Said[], state: Said["state"]): number {
  return list.filter((each) => each.state === state).length
}

/** Lists what of `what` was not compared: what could not be read as failed, and what was not reached as not run. */
function tell(what: "files" | "sources", list: readonly { state: string }[], how: How): void {
  const unread = countOf(list, "unread")
  const late = countOf(list, "not_reached")
  if (unread > 0) {
    how.failed.push({
      what,
      reason: "unread",
      count: unread,
      detail: "A file could not be opened, or not read to its end.",
    })
  }
  if (late > 0) {
    how.notRun.push({
      what,
      reason: "time_limit",
      count: late,
      detail: timePassed(how, "every file was compared"),
    })
  }
}

/** Each file the record names with what it was found to be: those that do not match first. */
export async function compareFiles(
  folder: ReachedFolder,
  record: MediaRecord,
  how: How,
): Promise<Pick<RecordReadOutput, "file_count" | "match_count" | "files">> {
  const said: FileSaid[] = []
  for (const named of record.files) said.push(await fileSaid(folder, named, how))
  tell("files", said, how)
  const matching = said.filter((each) => each.state === "match")
  const others = said.filter((each) => each.state !== "match")
  return {
    file_count: said.length,
    match_count: matching.length,
    files: capped([...others, ...matching], how.limit, "files", how.counts),
  }
}

/** A name the folder lists and the record does not spell, by its place among such names in the listing. */
type Listed = UnnamedSaid & { at: number }

/** The names the folder holds beside the record and the files it names; nothing where they could not all be told. */
export async function listUnnamed(
  folder: ReachedFolder,
  record: MediaRecord,
  how: How,
): Promise<Pick<RecordReadOutput, "unnamed_count" | "unnamed">> {
  const named = new Set([RECORD_NAME, ...record.files.map((file) => file.name)])
  /** The names the record spells that the folder lists as they are spelled. */
  const listed = new Set<string>()
  /** The first names that are plainly none of the record's, as many as a result lists, and how many there are. */
  const others: Listed[] = []
  let count = 0
  /** What the folder lists under another spelling of a name the read found something under. */
  const respelled: Listed[] = []
  /** Those of them that are found to be none of what the record names. */
  const strays: Listed[] = []
  let at = 0
  /** The call's time passed before every name was told: none is given, since some would read as all. */
  const outOfTime = (): Record<never, never> => {
    how.notRun.push({
      what: "unnamed",
      reason: "time_limit",
      detail: timePassed(how, "every name in the folder was told"),
    })
    return {}
  }
  try {
    if (how.late()) return outOfTime()
    for await (const entry of folder.entries()) {
      if (how.late()) return outOfTime()
      if (named.has(entry.name)) {
        listed.add(entry.name)
      } else if (how.found.has(folded(entry.name))) {
        respelled.push({ ...entry, at: at++ })
      } else {
        count += 1
        if (others.length < how.limit) others.push({ ...entry, at })
        at += 1
      }
    }
    // On a volume that folds case and form, one file answers to the name the record spells and to the one the
    // folder lists, and the folder lists it once. So a name in another spelling is the record's where the folder
    // does not list the record's own spelling beside it and the name holds the very thing that was found under
    // that spelling. A name that cannot be told to hold it is one the record does not name.
    for (const entry of respelled) {
      if (how.late()) return outOfTime()
      const twin = how.found.get(folded(entry.name))!
      const again = listed.has(twin.name) ? undefined : await folder.open(entry.name)
      if (again?.kind === "file") await again.handle.close().catch(noop)
      const is = again !== undefined && "info" in again ? again.info : undefined
      if (is?.dev !== twin.is.dev || is.ino !== twin.is.ino) strays.push(entry)
    }
  } catch (error) {
    // A folder that came to be another one fails the call. One that may be searched and not listed fails this part.
    if (isAbortError(error) || !isToolError(error) || error.code === "stale") throw error
    how.failed.push({ what: "unnamed", reason: "unread", detail: "The folder could not be listed." })
    return {}
  }
  // In the order the folder listed them, whichever of the two ways a name was told to be none of the record's.
  const unnamed = [...others, ...strays]
    .sort((one, other) => one.at - other.at)
    .slice(0, how.limit)
    .map(({ name, kind }) => ({ name: excerpt(name), kind }))
  count += strays.length
  if (count > unnamed.length) how.counts.unnamed = count - unnamed.length
  return { unnamed_count: count, unnamed }
}

/** What a file a caller named is found to be, held against the record's sources by its bytes. */
async function givenSaid(file: JudgedFile, index: number, record: MediaRecord, how: How): Promise<GivenSaid> {
  /** The file by its place and its path, as long as `size` says where a result can hold that. */
  const said = (size: bigint | number | undefined): Pick<GivenSaid, "index" | "path" | "size_bytes"> => ({
    index,
    path: file.path,
    ...sizeSaid(size),
  })
  if (how.late()) return { ...said(file.size), state: "not_reached" }
  // The file is as long as it is now, which need not be what it was when the call opened it.
  const now = await file.handle.stat({ bigint: true }).catch(() => undefined)
  if (now === undefined) return { ...said(undefined), state: "unread" }
  /** The record's sources of `bytes` bytes, each by its place. */
  const sized = (bytes: bigint): number[] =>
    record.sources.flatMap((source, at) => (BigInt(source.size_bytes) === bytes ? [at] : []))
  // A size first, and the bytes where a source is as long.
  if (sized(now.size).length === 0) return { ...said(now.size), state: "none" }
  const read = await hashed(file.handle, how)
  if (read === "unread") return { ...said(now.size), state: "unread" }
  if (read === "late") return { ...said(now.size), state: "not_reached" }
  // The file is held against the sources that are as long as what was read of it, to its end.
  const is = sized(BigInt(read.size_bytes)).filter((at) => record.sources[at]!.sha256 === read.sha256)
  return is.length === 0
    ? { ...said(read.size_bytes), state: "none" }
    : { ...said(read.size_bytes), state: "source", is }
}

/** The files a caller named against the record's sources, and each source with the files that are it. */
export async function compareSources(
  given: readonly JudgedFile[],
  record: MediaRecord,
  how: How,
): Promise<Pick<RecordReadOutput, "source_count" | "sources" | "given">> {
  const said: GivenSaid[] = []
  for (const [index, file] of given.entries()) said.push(await givenSaid(file, index, record, how))
  tell("sources", said, how)
  const sources: SourceSaid[] = record.sources.map((source, index) => ({
    index,
    name: excerpt(source.name),
    given: said.flatMap((each) => (each.is?.includes(index) ? [each.index] : [])),
  }))
  return {
    source_count: sources.length,
    sources: capped(sources, how.limit, "sources", how.counts),
    given: capped(said, how.limit, "given", how.counts),
  }
}
