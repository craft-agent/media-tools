import { spawn } from "node:child_process"
import type { Readable } from "node:stream"
import { StringDecoder } from "node:string_decoder"

/** How long a child that was sent SIGTERM may keep running before it is sent SIGKILL. */
const KILL_GRACE_MS = 2000
/** How long output may still arrive after the child exited, for a grandchild that keeps the pipes open. */
const DRAIN_MS = 100

export type ExecOptions = {
  cwd?: string
  /** The child's whole environment; nothing is merged in from this process. */
  env: Record<string, string>
  /** Text written to the child's stdin; without it stdin is not connected. */
  stdin?: string
  /** Stops the child (SIGTERM, then SIGKILL) and rejects with an `AbortError` when it aborts. */
  signal?: AbortSignal
  /** Stops the child (SIGTERM, then SIGKILL) after this many milliseconds. */
  timeoutMs?: number
  /**
   * The most bytes the child may print on each of stdout and stderr, counted apart. The child is stopped as on a
   * timeout when either passes it, and nothing more is kept of either; without it nothing is limited.
   */
  maxOutputBytes?: number
}

export type ExecResult = {
  /** The exit code, or -1 when the child ended on a signal. */
  code: number
  stdout: string
  stderr: string
  /** The signal that ended the child, when one did. */
  signal?: string
  /** Set when `timeoutMs` elapsed and the child was stopped for it. */
  timedOut?: true
  /** Set when an output passed `maxOutputBytes` and the child was stopped for it. */
  outputLimit?: true
}

/** The `AbortError` that stands for an aborted signal, whatever reason the signal carries. */
export function abortError(signal: AbortSignal): Error {
  const reason: unknown = signal.reason
  if (reason instanceof Error && reason.name === "AbortError") return reason
  const error = new Error("The operation was aborted", { cause: reason })
  error.name = "AbortError"
  return error
}

/**
 * Keeps a stream's bytes as UTF-8 text, a character split across chunks kept whole, and gives the text so far. Once
 * the bytes passed `limit` nothing more is kept, and `onLimit` is called once.
 */
function collectText(stream: Readable | null, limit: number | undefined, onLimit: () => void): () => string {
  const decoder = new StringDecoder("utf8")
  let text = ""
  let bytes = 0
  let passed = false
  stream?.on("data", (chunk: Buffer) => {
    if (passed) return
    bytes += chunk.length
    if (limit !== undefined && bytes > limit) {
      passed = true
      onLimit()
      return
    }
    text += decoder.write(chunk)
  })
  return () => text + decoder.end()
}

/**
 * Runs a program without a shell and collects its output as UTF-8. A program
 * that cannot be started rejects with the spawn error, whose `code` is
 * `"ENOENT"` when it is not on the `PATH` of `options.env`.
 *
 * The call settles as soon as the child exits, not when its pipes close: a
 * grandchild that inherited them gets `DRAIN_MS` to finish its output and is
 * then left alone.
 */
export function exec(argv: string[], options: ExecOptions): Promise<ExecResult> {
  const { signal } = options
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError(signal))
      return
    }
    const [program, ...args] = argv
    if (!program) {
      reject(new Error("exec needs a program to run"))
      return
    }

    const child = spawn(program, args, {
      cwd: options.cwd,
      env: options.env,
      shell: false,
      stdio: [options.stdin === undefined ? "ignore" : "pipe", "pipe", "pipe"],
    })

    let outputLimit = false
    const onLimit = () => {
      outputLimit = true
      stop()
    }
    const stdout = collectText(child.stdout, options.maxOutputBytes, onLimit)
    const stderr = collectText(child.stderr, options.maxOutputBytes, onLimit)
    if (options.stdin !== undefined) {
      // A child that exits without reading its stdin must not crash this process with EPIPE.
      child.stdin?.on("error", () => {})
      child.stdin?.end(options.stdin)
    }

    let settled = false
    let timedOut = false
    let exitedWith: { code: number | null; killedBy: NodeJS.Signals | null } | undefined
    let killTimer: ReturnType<typeof setTimeout> | undefined
    let drainTimer: ReturnType<typeof setTimeout> | undefined
    let timeoutTimer: ReturnType<typeof setTimeout> | undefined

    const settle = (outcome: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timeoutTimer)
      clearTimeout(drainTimer)
      signal?.removeEventListener("abort", onAbort)
      child.stdout?.destroy()
      child.stderr?.destroy()
      outcome()
    }

    /** Sends SIGTERM and, if the child is still there after the grace period, SIGKILL; false when it had exited already. */
    const stop = (): boolean => {
      if (exitedWith || child.exitCode !== null || child.signalCode !== null) return false
      child.kill("SIGTERM")
      killTimer ??= setTimeout(() => child.kill("SIGKILL"), KILL_GRACE_MS)
      return true
    }

    function onAbort() {
      stop()
      settle(() => reject(abortError(signal!)))
    }
    signal?.addEventListener("abort", onAbort, { once: true })
    if (options.timeoutMs !== undefined) {
      timeoutTimer = setTimeout(() => {
        if (!outputLimit) timedOut = stop()
      }, options.timeoutMs)
    }

    const finish = () =>
      settle(() => {
        const { code, killedBy } = exitedWith ?? { code: null, killedBy: null }
        resolve({
          code: code ?? -1,
          stdout: stdout(),
          stderr: stderr(),
          ...(killedBy ? { signal: killedBy } : {}),
          ...(timedOut ? { timedOut: true as const } : {}),
          ...(outputLimit ? { outputLimit: true as const } : {}),
        })
      })

    child.on("error", (error) => {
      clearTimeout(killTimer)
      settle(() => reject(error))
    })
    child.on("exit", (code, killedBy) => {
      clearTimeout(killTimer)
      exitedWith = { code, killedBy }
      drainTimer = setTimeout(finish, DRAIN_MS)
    })
    child.on("close", (code, killedBy) => {
      exitedWith ??= { code, killedBy }
      finish()
    })
  })
}
