import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

/** How long a test waits for a file a fixture writes, or for a process to be gone, in milliseconds. */
export const WAIT_MS = 10_000

/**
 * What a fixture leaves running: a program that prints nothing, so no closed output ends it, and that ends by
 * itself within the minute, so one a failed test left behind does not stay.
 */
export const SLEEPER = "sleep 60"

/** One column of what `ps` says of the process; undefined when there is no such process. */
function ps(pid: number, column: string): string | undefined {
  try {
    return execFileSync("ps", ["-o", `${column}=`, "-p", String(pid)], { encoding: "utf8", timeout: WAIT_MS }).trim()
  } catch (error) {
    // `ps` ends with 1 for a process that is not there. Anything else is a fault of the test's own, and is thrown.
    if ((error as { status?: unknown }).status === 1) return undefined
    throw error
  }
}

/** Whether the process still runs. One that has ended and waits to be collected by its parent does not. */
export function isAlive(pid: number): boolean {
  const state = ps(pid, "stat")
  return state !== undefined && !state.startsWith("Z")
}

/** Whether the process is gone within `ms`. */
export async function gone(pid: number, ms: number): Promise<boolean> {
  const deadline = Date.now() + ms
  while (isAlive(pid) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 50))
  return !isAlive(pid)
}

/** The process ID a fixture wrote to `file`; undefined until the file holds one. Never 0 or 1, which name no fixture. */
function pidIn(file: string): number | undefined {
  if (!existsSync(file)) return undefined
  const text = readFileSync(file, "utf8").trim()
  if (!/^[0-9]+$/.test(text)) return undefined
  const pid = Number(text)
  return pid > 1 ? pid : undefined
}

/** Waits until `file` holds a process ID, and gives it; throws when it never does. */
export async function recordedPid(file: string): Promise<number> {
  const deadline = Date.now() + WAIT_MS
  while (Date.now() < deadline) {
    const pid = pidIn(file)
    if (pid !== undefined) return pid
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error("the fixture never recorded a process ID")
}

/**
 * Runs `work` with a file for a fixture's process ID, and afterwards ends the process the file names when it is
 * still the sleeper. By then the ID could name another process, which is left alone.
 */
export async function withPidFile(work: (file: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "processes-"))
  const file = join(dir, "pid")
  try {
    await work(file)
  } finally {
    const pid = pidIn(file)
    if (pid !== undefined && ps(pid, "command") === SLEEPER) process.kill(pid, "SIGKILL")
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * A shell script that starts the sleeper as a program of its own, writes that program's ID to `file` and then does
 * `after`. The sleeper waits for the file before it starts, so its ID is there before anything `after` does.
 */
export function family(file: string, after = "wait"): string {
  const path = JSON.stringify(file)
  return `(while [ ! -s ${path} ]; do :; done; exec ${SLEEPER}) & echo $! > ${path}; ${after}`
}
