import { constants } from "node:os"

/** The signals that ask a process to end. */
export const END_SIGNALS = ["SIGTERM", "SIGINT", "SIGHUP"] as const

/** The parts of a process this reads: its signals and its exit. A test supplies its own. */
export type Ending = {
  once(signal: (typeof END_SIGNALS)[number], listener: () => void): unknown
  exit(code: number): unknown
}

/** The exit code a shell gives a process that a signal ended: 128 and the signal's number. */
export function exitCodeOf(signal: (typeof END_SIGNALS)[number]): number {
  return 128 + constants.signals[signal]
}

/**
 * Makes the process exit when it is asked to end. Left to the signal's own action it would end at once, with no
 * `exit` listener run, and a program one of its calls was running would be left behind: such a program leads a
 * process group of its own, which a signal sent to this process's group does not reach.
 */
export function exitOnEndSignals(target: Ending = process): void {
  for (const signal of END_SIGNALS) target.once(signal, () => target.exit(exitCodeOf(signal)))
}
