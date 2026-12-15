import { spawn } from "node:child_process"
import type { Readable } from "node:stream"
import { StringDecoder } from "node:string_decoder"

/** How long a child that was sent SIGTERM may keep running before it is sent SIGKILL. */
const KILL_GRACE_MS = 2000
/** How long output may still arrive after the child exited, for a grandchild that keeps the pipes open. */
const DRAIN_MS = 100

/** The process groups whose leader still runs, each by the ID of that child. */
const liveGroups = new Set<number>()
/** Whether this process's exit is listened for yet; one listener serves every call. */
let watchingExit = false

/** Kills the process group `leader` leads; a group with no process left in it takes no signal. */
function killGroup(leader: number): void {
  try {
    process.kill(-leader, "SIGKILL")
  } catch {
    // No process is left in the group.
  }
}

/**
 * Has the group killed if this process exits while the group's leader still runs. A group of its own is not
 * reached by a signal sent to this process's group, and a process that is ending has no later moment to stop it.
 * A process that ends without running its listeners, killed outright or by a signal it does not handle, stops
 * nothing.
 */
function watch(leader: number): void {
  liveGroups.add(leader)
  if (watchingExit) return
  watchingExit = true
  process.on("exit", () => {
    for (const each of liveGroups) killGroup(each)
  })
}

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
  /**
   * Makes the child the leader of a process group of its own, and stops that whole group with SIGKILL, at once:
   * the child and every program it started that stayed in the group. Without it only the child is stopped, with
   * SIGTERM first.
   */
  group?: true
  /**
   * The name the child is told it was started under, in place of the program's path. A program that decides what
   * it is from that name needs it when it is started by another path than the one it was found under.
   */
  argv0?: string
  /**
   * Open files the child gets as its descriptors 3, 4 and so on, in this order. Each is shared with this process,
   * its position included, so a file is opened for the child alone, and closed by whoever opened it once the call
   * has settled.
   */
  files?: readonly number[]
  /** Takes what the child prints on stdout as bytes, in place of keeping it as text: see `ByteSink`. */
  bytes?: ByteSink
}

/**
 * Where the bytes a child prints on stdout go, in order. While a promise `take` returned is pending nothing more
 * is read, so the child waits for a slow taker and no more than a chunk is held. `max` is the most bytes the child
 * may print: it is stopped when it prints more, and the chunk that passes the bound is not handed on.
 *
 * The call then waits for stdout to come to its end, however long the child has been gone, since every byte
 * counts: the time limit is what ends a wait for an output something else keeps open.
 */
export type ByteSink = { take(chunk: Uint8Array): void | Promise<void>; max: number }

export type ExecResult = {
  /** The exit code, or -1 when the child ended on a signal. */
  code: number
  stdout: string
  stderr: string
  /** The signal that ended the child, when one did. */
  signal?: string
  /** Set when `timeoutMs` elapsed and the child was stopped for it, or its stdout had not ended for a sink. */
  timedOut?: true
  /** Set when an output passed `maxOutputBytes` and the child was stopped for it. */
  outputLimit?: true
  /** With `bytes`: how many bytes the sink was handed. */
  bytes?: number
  /** Set when stdout passed the sink's `max` and the child was stopped for it. */
  bytesLimit?: true
  /** Set when a sink's stdout closed without coming to its end, so the bytes handed on are not all of them. */
  incomplete?: true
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
 * then left alone. With `group`, a stop takes what the child started with it,
 * and so does the exit of this process while the child runs; a child that has
 * exited by itself leaves what it started, as before.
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
      stdio: [options.stdin === undefined ? "ignore" : "pipe", "pipe", "pipe", ...(options.files ?? [])],
      detached: options.group === true,
      ...(options.argv0 === undefined ? {} : { argv0: options.argv0 }),
    })
    const group = options.group ? child.pid : undefined
    if (group !== undefined) watch(group)

    let outputLimit = false
    const onLimit = () => {
      outputLimit = true
      stop()
      // With a sink the call does not wait for the sink once the child is gone: nothing more is handed on.
      if (sink) sinkDone()
    }
    const sink = options.bytes
    const stdout = sink ? () => "" : collectText(child.stdout, options.maxOutputBytes, onLimit)
    const stderr = collectText(child.stderr, options.maxOutputBytes, onLimit)

    if (options.stdin !== undefined) {
      // A child that exits without reading its stdin must not crash this process with EPIPE.
      child.stdin?.on("error", () => {})
      child.stdin?.end(options.stdin)
    }

    let settled = false
    let timedOut = false
    /** With a sink: the bytes handed on, and whether they passed the bound. */
    let handed = 0
    let bytesLimit = false
    /** With a sink: whether every byte was taken to the end of stdout, or stdout broke off before it. */
    let ended = false
    let broke = false
    /** Whether the child is gone and each of its outputs has closed. */
    let closed = false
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
      if (group !== undefined) liveGroups.delete(group)
      child.stdout?.destroy()
      child.stderr?.destroy()
      outcome()
    }

    /**
     * Stops the child; false when it had exited already, and nothing is signalled then. A child alone is sent
     * SIGTERM and, if it is still there after the grace period, SIGKILL. A group is killed at once: what a stopped
     * program was writing is not used, so it has nothing to finish, and a signal it could ignore would leave it
     * running after this process, which a group of its own no longer ends with.
     *
     * A group is never signalled once its leader has exited. Its number is the leader's ID, which is the leader's
     * only until this process has collected it: afterwards the number may come to name another group.
     */
    const stop = (): boolean => {
      if (exitedWith || child.exitCode !== null || child.signalCode !== null) return false
      if (group !== undefined) {
        killGroup(group)
        return true
      }
      child.kill("SIGTERM")
      killTimer ??= setTimeout(() => child.kill("SIGKILL"), KILL_GRACE_MS)
      return true
    }

    function onAbort() {
      stop()
      settle(() => reject(abortError(signal!)))
    }
    signal?.addEventListener("abort", onAbort, { once: true })

    /** Stops the child and rejects with what a sink threw. */
    function fail(error: unknown) {
      stop()
      settle(() => reject(error))
    }

    if (options.timeoutMs !== undefined) {
      timeoutTimer = setTimeout(() => {
        if (outputLimit || bytesLimit) return
        const stopped = stop()
        if (!sink) {
          timedOut = stopped
          return
        }
        if (!stopped && ended) return
        timedOut = true
        // A child that was gone already has no exit to wait for: its output is kept open by something else, or
        // held back by a taker, and the wait ends here.
        if (!stopped) finish()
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
          ...(sink ? { bytes: handed } : {}),
          ...(bytesLimit ? { bytesLimit: true as const } : {}),
          ...(sink && !ended && !timedOut && !bytesLimit && !outputLimit ? { incomplete: true as const } : {}),
        })
      })

    /**
     * With a sink: settles once the child is gone and nothing more will be handed on, because every byte was
     * taken, stdout broke off, or the child was stopped. Outputs that are still open get the drain time.
     */
    const sinkDone = () => {
      if (settled || !exitedWith || !(ended || broke || bytesLimit || outputLimit || timedOut)) return
      if (closed) finish()
      else drainTimer ??= setTimeout(finish, DRAIN_MS)
    }

    if (sink && child.stdout) {
      const stream: AsyncIterable<Buffer> = child.stdout
      /**
       * Hands stdout on chunk by chunk. The next chunk is read only once the sink has taken the one before, which
       * is what makes the child wait: pausing the stream from a listener does not hold back a runtime that has
       * more chunks at hand. The end counts only once the last chunk was taken, which can be after the child and
       * its outputs are gone.
       */
      const handOn = async () => {
        for await (const chunk of stream) {
          if (settled || timedOut || outputLimit) return
          if (handed + chunk.length > sink.max) {
            bytesLimit = true
            stop()
            return
          }
          handed += chunk.length
          try {
            await sink.take(chunk)
          } catch (error) {
            // A stop that is under way keeps its reason: the call had given up on the sink before it failed.
            if (!outputLimit && !timedOut) fail(error)
            return
          }
        }
        ended = true
      }
      handOn()
        .catch(() => {
          // The stream was destroyed or failed under the loop. No more of it can be handed on, so a child that
          // still runs is stopped.
          broke = true
          if (!settled) stop()
        })
        .then(sinkDone)
    }

    child.on("error", (error) => {
      clearTimeout(killTimer)
      settle(() => reject(error))
    })
    child.on("exit", (code, killedBy) => {
      clearTimeout(killTimer)
      if (group !== undefined) liveGroups.delete(group)
      exitedWith = { code, killedBy }
      if (settled) return
      if (sink) sinkDone()
      else drainTimer = setTimeout(finish, DRAIN_MS)
    })
    child.on("close", (code, killedBy) => {
      exitedWith ??= { code, killedBy }
      closed = true
      if (sink) sinkDone()
      else finish()
    })
  })
}
