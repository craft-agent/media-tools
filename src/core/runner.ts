import { basename } from "node:path"
import { cut } from "./describe"
import { ToolError } from "./errors"
import { exec, type ByteSink, type ExecResult } from "./exec"

/** The variables every program gets when they are set and not empty: enough to find itself and its files. */
const BASE_PASS = ["PATH", "HOME", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE"] as const
/** Always set, so no program waits on a person and its output parses the same everywhere. */
const FIXED_ENV = { NO_COLOR: "1", TERM: "dumb" } as const
/** The code point budget of the program's own words in a failure message, including an ellipsis when cut. */
const MAX_FAILURE_TEXT = 300
/** The most bytes of each of a program's two outputs the runner keeps unless a call asks for less: 8 MiB. */
export const MAX_OUTPUT_BYTES = 8_388_608
/** The bytes of a mebibyte, which a failure message counts the limit in. */
const MEBIBYTE = 1_048_576
/** The significant digits of the limit in a failure message. */
const LIMIT_DIGITS = 3

export type RunOptions = {
  /** The environment the passed-through variables are read from (never merged whole). */
  env: Readonly<Record<string, string | undefined>>
  /** Further variable names passed through when set, beyond the base set. */
  pass?: readonly string[]
  /** Fixed values; they win over anything passed through. */
  set?: Readonly<Record<string, string>>
  /** Text written to the program's stdin; without it stdin is not connected. */
  stdin?: string
  cwd?: string
  /** Required: every call has a time limit. */
  timeoutMs: number
  signal?: AbortSignal
  /** The program's name in messages; defaults to the basename of `argv[0]`. */
  name?: string
  /** The most bytes of each of stdout and stderr the program may print; `MAX_OUTPUT_BYTES` when left out. */
  maxOutputBytes?: number
  /** The name the program is told it was started under, in place of `argv[0]`. */
  argv0?: string
  /** Open files the program gets as its descriptors 3, 4 and so on; see `ExecOptions.files`. */
  files?: readonly number[]
  /** Takes the program's stdout as bytes, within the sink's bound; `maxOutputBytes` then bounds stderr alone. */
  bytes?: ByteSink
}

function childEnv(options: RunOptions): Record<string, string> {
  const env: Record<string, string> = {}
  for (const name of [...BASE_PASS, ...(options.pass ?? [])]) {
    const value = options.env[name]
    if (value) env[name] = value
  }
  return { ...env, ...FIXED_ENV, ...options.set }
}

function spawnFailure(error: unknown, name: string): unknown {
  if (!(error instanceof Error) || error.name === "AbortError") return error
  switch ((error as NodeJS.ErrnoException).code) {
    case "ENOENT":
      return new ToolError("not_found", `${name} was not found; is it installed and on PATH?`, {
        cause: error,
        details: { program: name },
      })
    case "EACCES":
      return new ToolError("forbidden", `${name} could not be run: permission denied.`, {
        cause: error,
        details: { program: name },
      })
    default:
      return new ToolError("internal_error", `${name} could not be run: ${error.message}`, { cause: error })
  }
}

/**
 * Runs a program through `exec` with an explicit environment: the base
 * variables and the `pass` names read from `options.env` when set, `NO_COLOR`
 * and `TERM` switched to a plain terminal, then `set` over all of it.
 *
 * A program that is not found, cannot be run, outlives `timeoutMs`, prints
 * more than `maxOutputBytes` on one output, or gives a sink more than its
 * bound or less than all of its output throws a `ToolError`; an abort
 * rethrows its `AbortError`. A non-zero exit is returned, since what it means
 * is the caller's to decide (see `exitFailure`).
 *
 * The program leads a process group of its own, and each of those stops takes
 * the group: the program and every program it started.
 */
export async function run(argv: readonly string[], options: RunOptions): Promise<ExecResult> {
  const name = options.name ?? basename(argv[0] ?? "")
  const limit = options.maxOutputBytes ?? MAX_OUTPUT_BYTES
  // What a sink throws is the sink's failure, and says nothing of the program: a sink that found no file of its
  // own must not read as a program that was not found. So it is kept, to be told from a failure to start.
  let thrownBySink: { error: unknown } | undefined
  const sink = options.bytes
  const bytes: ByteSink | undefined = sink && {
    max: sink.max,
    async take(chunk) {
      try {
        await sink.take(chunk)
      } catch (error) {
        thrownBySink = { error }
        throw error
      }
    },
  }
  let result: ExecResult
  try {
    result = await exec([...argv], {
      cwd: options.cwd,
      env: childEnv(options),
      stdin: options.stdin,
      signal: options.signal,
      timeoutMs: options.timeoutMs,
      maxOutputBytes: limit,
      group: true,
      argv0: options.argv0,
      files: options.files,
      bytes,
    })
  } catch (error) {
    if (thrownBySink?.error === error) throw error
    throw spawnFailure(error, name)
  }
  if (result.timedOut) {
    const seconds = Math.ceil(options.timeoutMs / 1000)
    throw new ToolError("upstream_error", `${name} did not finish within ${seconds} s.`, {
      details: { program: name, timeout_seconds: seconds },
    })
  }
  if (result.outputLimit) {
    const mebibytes = Number((limit / MEBIBYTE).toPrecision(LIMIT_DIGITS))
    throw new ToolError("upstream_error", `${name} printed more than ${mebibytes} MiB.`, {
      details: { program: name, limit_bytes: limit },
    })
  }
  if (result.bytesLimit && options.bytes) {
    throw new ToolError("upstream_error", `${name} gave more than the ${options.bytes.max} bytes it may.`, {
      details: { program: name, limit_bytes: options.bytes.max },
    })
  }
  if (result.incomplete) {
    throw new ToolError("upstream_error", `${name} did not give its output to the end.`, {
      details: { program: name },
    })
  }
  return result
}

/** The last line of `text` that is not blank, trimmed; undefined when every line is. */
export function lastLine(text: string): string | undefined {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "")
  return lines[lines.length - 1]
}

/**
 * The `upstream_error` for a program that exited non-zero: its last non-empty
 * line of stderr, else of stdout, clipped. A program ended by a signal is
 * reported as stopped by it.
 */
export function exitFailure(result: ExecResult, name: string): ToolError {
  const line = lastLine(result.stderr) ?? lastLine(result.stdout)
  const text = line === undefined ? "." : `: ${cut(line, MAX_FAILURE_TEXT)}`
  const message = result.signal
    ? `${name} was stopped by ${result.signal}${text}`
    : `${name} failed (exit ${result.code})${text}`
  return new ToolError("upstream_error", message, {
    details: { program: name, exit_code: result.code },
  })
}
