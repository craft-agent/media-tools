import { delimiter } from "node:path"
import { isToolError, type ErrorCode } from "../errors"
import { abortError, type ExecResult } from "../exec"
import { exitFailure, run } from "../runner"
import type { ToolContext } from "../tool"
import { toldName, type FoundProgram, type LookupContext, type Search } from "./find"
import {
  parseDecoded,
  parseFilters,
  parseFlagged,
  parseOptions,
  parseProtocols,
  parseVersion,
  type ListName,
  type Protocols,
} from "./lists"
import { START_DIRECTORY, type ProgramName } from "./names"

/** How long a question asked of a build may take, in milliseconds; see "Limits" in `docs/conventions.md`. */
export const ASK_TIMEOUT_MS = 15_000

/**
 * What `PATH` is for a program when no directory was searched: a name no directory can have, so a program that
 * names a helper finds none. An empty `PATH`, and in some shells a missing one, stands for the current directory.
 */
export const NO_DIRECTORY = "/dev/null"

/** The failures of a run that say the program gave no answer; any other is a fault of the call, and is thrown. */
const NO_ANSWER_CODES: readonly ErrorCode[] = ["not_found", "forbidden", "upstream_error"]

/** The parts of a call's context a run of a program reads. */
export type RunContext = LookupContext & Pick<ToolContext, "signal">

/** What every run of a program takes from its call. */
export type RunBasics = {
  /** Where the runner reads the variables it passes through. */
  env: Readonly<Record<string, string | undefined>>
  /** The `PATH` the lookup searched, in place of the one the call was started with. */
  set: Readonly<Record<string, string>>
  signal?: AbortSignal
}

/** The basics of the runs of one call, from the search the call's lookups go by. */
export function runBasics(ctx: RunContext, search: Search): RunBasics {
  return {
    env: ctx.runtime?.env ?? {},
    set: { PATH: search.directories.length > 0 ? search.directories.join(delimiter) : NO_DIRECTORY },
    signal: ctx.signal,
  }
}

/** A build's answer to a question, or the sentence that says why it gave none. */
export type Answer<T> = { answer: T } | { noAnswer: string }

/** The names on a list that is no list of protocols. */
export type NamedList = Exclude<ListName, "protocols">

function versionArguments(name: ProgramName): string[] {
  return name === "rsvg-convert" ? ["--version"] : ["-hide_banner", "-version"]
}

/** Throws when the call was cancelled: a run that ended at the same moment must not read as an answer. */
function live(basics: RunBasics): void {
  if (basics.signal?.aborted) throw abortError(basics.signal)
}

/**
 * Runs a program's own version or listing command and gives what it printed. A program that cannot be run, does
 * not finish in time, prints past the bound or exits with a failure gave no answer. A cancelled call throws, and so
 * does a fault that says nothing of the program, such as a process that could not be made.
 */
async function ask(
  program: FoundProgram,
  args: string[],
  basics: RunBasics,
  timeoutMs: number,
): Promise<Answer<string>> {
  let result: ExecResult
  try {
    result = await run([program.file, ...args], {
      ...basics,
      cwd: START_DIRECTORY,
      timeoutMs,
      name: program.name,
      argv0: toldName(program),
    })
  } catch (error) {
    live(basics)
    if (isToolError(error) && NO_ANSWER_CODES.includes(error.code)) return { noAnswer: error.message }
    throw error
  }
  live(basics)
  return result.code === 0 ? { answer: result.stdout } : { noAnswer: exitFailure(result, program.name).message }
}

/** The list a build printed, or that it printed none where it was asked for one. */
function listOf<T>(program: FoundProgram, list: ListName, read: T | undefined): Answer<T> {
  return read === undefined ? { noAnswer: `${program.name} did not give its ${list}.` } : { answer: read }
}

/** Asks a program for its version: the text its first line gives. */
export async function askVersion(
  program: FoundProgram,
  basics: RunBasics,
  timeoutMs = ASK_TIMEOUT_MS,
): Promise<Answer<string>> {
  const printed = await ask(program, versionArguments(program.name), basics, timeoutMs)
  if ("noAnswer" in printed) return printed
  const version = parseVersion(program.name, printed.answer)
  return version === undefined ? { noAnswer: `${program.name} did not say its version.` } : { answer: version }
}

/** Asks a build of ffmpeg or ffprobe for the protocols it can open, by direction. */
export async function askProtocols(
  program: FoundProgram,
  basics: RunBasics,
  timeoutMs = ASK_TIMEOUT_MS,
): Promise<Answer<Protocols>> {
  const printed = await ask(program, ["-hide_banner", "-protocols"], basics, timeoutMs)
  return "noAnswer" in printed ? printed : listOf(program, "protocols", parseProtocols(printed.answer))
}

/** What a build is asked for each list by: the list's own option, and the long help for the options. */
function listArguments(list: NamedList): string[] {
  return ["-hide_banner", ...(list === "options" ? ["-h", "long"] : [`-${list}`])]
}

/** The names a build printed for a list, read as that list is laid out. */
function namesOf(program: FoundProgram, list: NamedList, printed: string): Set<string> | undefined {
  switch (list) {
    case "filters":
      return parseFilters(printed)
    case "codecs":
      return parseDecoded(printed)
    case "options":
      return parseOptions(program.name, printed)
    default:
      return parseFlagged(printed)
  }
}

/**
 * Asks a build of ffmpeg or ffprobe for the names on one of its other lists. Of its codecs the names are those
 * it decodes, and its options are those its long help names.
 */
export async function askNames(
  program: FoundProgram,
  list: NamedList,
  basics: RunBasics,
  timeoutMs = ASK_TIMEOUT_MS,
): Promise<Answer<ReadonlySet<string>>> {
  const printed = await ask(program, listArguments(list), basics, timeoutMs)
  if ("noAnswer" in printed) return printed
  return listOf(program, list, namesOf(program, list, printed.answer))
}
