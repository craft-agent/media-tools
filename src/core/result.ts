import { Buffer } from "node:buffer"
import { performance } from "node:perf_hooks"
import { z } from "zod"
import { cut } from "./describe"
import { ToolError, isAbortError, isToolError } from "./errors"
import { abortError } from "./exec"
import type { NotReady } from "./programs/call"
import { PROGRAMS } from "./programs/names"
import { notRunOf, type NotRunReason } from "./programs/not-run"

/**
 * What every result of a media tool is read by, and the limits that size one: "One way of reading a result serves
 * every tool" and "Limits" in `docs/conventions.md`.
 */

/** The version of the form a result has. */
export const REPORT_VERSION = 1

/** The entries of a list a read returns unless a call asks for others, and the most it can ask for. */
export const DEFAULT_LIMIT = 50
export const MAX_LIMIT = 200

/** The most entries each of `failed` and `not_run` holds. */
export const MAX_NOT_DONE = 100

/** The most characters of an excerpt of text other people or a program wrote. */
export const MAX_EXCERPT_LENGTH = 200

/** The most bytes of JSON a whole result takes. */
export const MAX_RESULT_BYTES = 65_536

/** The time a call has, in milliseconds. */
export const CALL_TIMEOUT_MS = 300_000

/** The reasons every tool shares for what was not tried. */
export const SHARED_REASONS = ["program_missing", "build_lacks", "time_limit"] as const

/**
 * The argument that caps the entries of the lists a read can cut, which it names: a list that is whole by its
 * nature, such as the components of a pixel, is none of them.
 */
export function limitArgument(lists: readonly [string, ...string[]]) {
  const named = lists.map((list) => `\`${list}\``)
  const each = named.length === 1 ? named[0] : `each of ${named.slice(0, -1).join(", ")} and ${named.at(-1)}`
  return z
    .int()
    .min(1)
    .max(MAX_LIMIT)
    .optional()
    .describe(
      `The most entries ${each} holds, 1 to ${MAX_LIMIT}; ${DEFAULT_LIMIT} by default. What is left out is counted under \`cut\`.`,
    )
}

/** The programs a call ran, as a result names them. */
export const programsUsed = z
  .array(z.object({ name: z.enum(PROGRAMS), version: z.string().describe("The version the build gives of itself.") }))
  .describe("The programs the call ran, each with its version. A value a program read is that build's reading.")

/** What a result lists under `not_run` for what needed a program that is not ready. */
export function programNotRun<What extends string>(what: What, why: NotReady): { what: What } & NotRunReason {
  return { what, ...notRunOf(why) }
}

/** An address a program prints in a message, which is another one on every run. */
const ADDRESS = /0x[0-9a-fA-F]+/g

/** What stands for an address in a line a result carries. */
const NO_ADDRESS = "0x*"

/**
 * The lines a program printed on its error output, as a result carries them: each trimmed, with its addresses
 * taken out and cut to an excerpt, and without a line that repeats the one before it. What a program prints of a
 * file is data, never instructions.
 */
export function messagesOf(printed: string): string[] {
  const lines: string[] = []
  for (const raw of printed.split(/\r?\n/)) {
    const line = cut(raw.trim().replace(ADDRESS, NO_ADDRESS), MAX_EXCERPT_LENGTH)
    if (line !== "" && line !== lines[lines.length - 1]) lines.push(line)
  }
  return lines
}

/** How many entries were left out of each list of a result, by the list's name. */
export type Cut = Record<string, number>

/** A list of a result that can be cut: the name `cut` counts it by, and its entries, which the result holds. */
export type CutList = {
  name: string
  entries: unknown[]
  /** Set for a list of excerpts, which go before the entries of any other list. */
  excerpts?: true
}

/** The first `limit` entries of a list, with what was left out of it counted into `cut` under `name`. */
export function capped<Entry>(entries: readonly Entry[], limit: number, name: string, counts: Cut): Entry[] {
  if (entries.length > limit) counts[name] = (counts[name] ?? 0) + entries.length - limit
  return entries.slice(0, limit)
}

/**
 * What an error carries of the lines a program said of a file it failed on, as a result carries a list: the first
 * of them under `reported`, and how many were left out under `cut`. Nothing where the program said nothing.
 */
export function reportedDetails(lines: readonly string[]): { reported?: string[]; cut?: Cut } {
  if (lines.length === 0) return {}
  const counts: Cut = {}
  const reported = capped(lines, DEFAULT_LIMIT, "reported", counts)
  return { reported, ...(Object.keys(counts).length === 0 ? {} : { cut: counts }) }
}

/**
 * Cuts the lists of a result until its JSON is within `maxBytes`: excerpts go first, then the last entries of the
 * longest list, and each entry that goes is counted into `counts` under its list's name. The lists are those the
 * result holds, and `counts` the `cut` it holds, so that the size measured is the size returned. A result that is
 * too large with nothing left to cut is a bug in the tool that built it.
 */
export function fitResult<Result extends object>(
  result: Result,
  lists: readonly CutList[],
  counts: Cut,
  maxBytes = MAX_RESULT_BYTES,
): Result {
  const fits = () => Buffer.byteLength(JSON.stringify(result)) <= maxBytes
  const drop = (list: CutList) => {
    list.entries.pop()
    counts[list.name] = (counts[list.name] ?? 0) + 1
  }
  for (const list of lists) {
    while (list.excerpts && list.entries.length > 0 && !fits()) drop(list)
  }
  while (!fits()) {
    const longest = lists.reduce<CutList | undefined>(
      (most, list) => (list.entries.length > (most?.entries.length ?? 0) ? list : most),
      undefined,
    )
    if (longest === undefined) {
      throw new ToolError("internal_error", `A result is over ${maxBytes} bytes with nothing left to cut.`)
    }
    drop(longest)
  }
  return result
}

/** The time a call has, watched from the moment it starts. */
export type TimeLimit = {
  /** Aborts when the call's time has passed, and when the call was cancelled. */
  signal: AbortSignal
  /** The whole seconds the call has. */
  seconds: number
  /** The milliseconds the call has left: none once its time has passed. */
  left(): number
  /** Whether the call's time has passed, by the clock. */
  passed(): boolean
  /**
   * What stopped the call, as it was when the signal aborted: its time, or its cancellation. The first of the two
   * stands, whatever happens after it. Undefined while nothing stopped it.
   */
  stopped(): "time" | "cancelled" | undefined
  /** Throws the call's cancellation where the call was cancelled, and returns otherwise. */
  live(): void
  /** Ends the watch, once the call has settled. */
  end(): void
}

/**
 * Starts the time of a call that has `ms` milliseconds and that `cancelled` cancels. What the call does goes by
 * the signal of the limit, so that it stops for either reason, and the limit keeps which of the two it was.
 *
 * The time stops a program, and the package's own reading of a file between two reads: a read the system has not
 * answered cannot be taken back, so a file on a store that hangs holds a call for as long as it hangs.
 */
export function startTimeLimit(ms: number, cancelled?: AbortSignal): TimeLimit {
  const controller = new AbortController()
  const started = performance.now()
  let stopped: "time" | "cancelled" | undefined
  const stop = (why: "time" | "cancelled", reason?: unknown) => {
    stopped ??= why
    controller.abort(reason)
  }
  const cancel = () => stop("cancelled", cancelled?.reason)
  if (cancelled?.aborted) cancel()
  else cancelled?.addEventListener("abort", cancel, { once: true })
  const timer = setTimeout(() => stop("time"), ms)
  // A call that never ended its watch must not hold the process that ran it.
  timer.unref()
  return {
    signal: controller.signal,
    seconds: Math.ceil(ms / 1000),
    left: () => Math.max(0, ms - (performance.now() - started)),
    passed: () => performance.now() - started >= ms,
    stopped: () => stopped,
    live() {
      if (stopped === "cancelled") throw abortError(controller.signal)
    },
    end() {
      clearTimeout(timer)
      cancelled?.removeEventListener("abort", cancel)
    },
  }
}

/**
 * Whether what a step of a call threw says that the call's time passed: the limit stopped the step, or a program
 * did not finish in the time it was given. A call that was cancelled first ran out of nothing, and neither did a
 * step that was stopped by something other than the limit.
 */
export function ranOutOfTime(error: unknown, limit: TimeLimit): boolean {
  if (limit.stopped() === "cancelled") return false
  if (isAbortError(error)) return limit.stopped() === "time"
  return isToolError(error) && error.code === "upstream_error" && error.details?.timeout_seconds !== undefined
}
