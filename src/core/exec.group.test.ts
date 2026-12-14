import { describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import { exec } from "./exec"
import { SLEEPER, WAIT_MS, family, gone, recordedPid, withPidFile } from "./processes.testing"

const ENV = { PATH: process.env.PATH ?? "" }

describe("exec with a process group", () => {
  test("a child stopped alone leaves what it started running", async () => {
    await withPidFile(async (file) => {
      const controller = new AbortController()
      const pending = exec(["sh", "-c", family(file)], { env: ENV, signal: controller.signal })
      try {
        const sleeper = await recordedPid(file)
        controller.abort()
        await pending.catch(() => {})
        expect(await gone(sleeper, 500)).toBe(false)
      } finally {
        controller.abort()
      }
    })
  })

  test("a child that leads a group is stopped with what it started", async () => {
    await withPidFile(async (file) => {
      const controller = new AbortController()
      const pending = exec(["sh", "-c", family(file)], { env: ENV, signal: controller.signal, group: true })
      try {
        const sleeper = await recordedPid(file)
        controller.abort()
        const error = await pending.catch((e: unknown) => e)
        expect((error as Error).name).toBe("AbortError")
        expect(await gone(sleeper, WAIT_MS)).toBe(true)
      } finally {
        controller.abort()
      }
    })
  })

  test("a time limit kills the group, and the result names the signal", async () => {
    await withPidFile(async (file) => {
      const result = await exec(["sh", "-c", family(file)], { env: ENV, timeoutMs: 2000, group: true })
      expect(result.timedOut).toBe(true)
      expect(result.signal).toBe("SIGKILL")
      expect(await gone(await recordedPid(file), WAIT_MS)).toBe(true)
    })
  })

  test("an output past the limit kills the group, also what in it printed nothing", async () => {
    await withPidFile(async (file) => {
      // The shell becomes the program that prints. The sleeper holds the same outputs and never writes to them.
      const script = family(file, "exec yes")
      const result = await exec(["sh", "-c", script], { env: ENV, maxOutputBytes: 10_000, group: true })
      expect(result.outputLimit).toBe(true)
      expect(result.signal).toBe("SIGKILL")
      expect(await gone(await recordedPid(file), WAIT_MS)).toBe(true)
    })
  })

  test("a child that exits by itself, with no stop, leaves what it started", async () => {
    await withPidFile(async (file) => {
      const result = await exec(["sh", "-c", family(file, "exit 0")], { env: ENV, group: true })
      expect(result).toEqual({ code: 0, stdout: "", stderr: "" })
      expect(await gone(await recordedPid(file), 500)).toBe(false)
    })
  })

  test("a child that leads a group is collected as any other", async () => {
    const result = await exec(["sh", "-c", "echo out; echo err >&2; exit 4"], { env: ENV, group: true })
    expect(result).toEqual({ code: 4, stdout: "out\n", stderr: "err\n" })
  })
})

/**
 * A program that starts a shell through `exec`, which starts the sleeper and writes its ID to the file the program
 * is given, and that exits as soon as the ID is there. Its second argument says whether the shell leads a group.
 */
const EXITS_EARLY = `
import { existsSync, readFileSync } from "node:fs"
import { exec } from ${JSON.stringify(new URL("./exec.ts", import.meta.url).href)}

const [file, mode] = process.argv.slice(2)
const options = { env: { PATH: process.env.PATH ?? "" }, ...(mode === "group" ? { group: true } : {}) }
exec(["sh", "-c", '${SLEEPER} & echo $! > "$0"; wait', file], options).catch(() => {})
const deadline = Date.now() + ${WAIT_MS}
setInterval(() => {
  if (existsSync(file) && readFileSync(file, "utf8").trim() !== "") process.exit(0)
  if (Date.now() > deadline) process.exit(3)
}, 20)
`

/** Runs `EXITS_EARLY` to its end under this runtime, and gives the ID of the sleeper it left or took with it. */
async function exitEarly(file: string, mode: "group" | "alone"): Promise<number> {
  const script = `${file}.mjs`
  writeFileSync(script, EXITS_EARLY)
  execFileSync(process.execPath, [script, file, mode], { env: ENV, timeout: 2 * WAIT_MS })
  return recordedPid(file)
}

describe("a process that exits while a child of its call still runs", () => {
  test("takes the group that child leads with it", async () => {
    await withPidFile(async (file) => {
      expect(await gone(await exitEarly(file, "group"), WAIT_MS)).toBe(true)
    })
  })

  test("leaves a child that leads no group, as it always did", async () => {
    await withPidFile(async (file) => {
      expect(await gone(await exitEarly(file, "alone"), 500)).toBe(false)
    })
  })
})
