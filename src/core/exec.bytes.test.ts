import { describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { isAbortError, isToolError } from "./errors"
import { exec, type ByteSink } from "./exec"
import { WAIT_MS, family, gone, recordedPid, withPidFile } from "./processes.testing"
import { run } from "./runner"

const ENV = { PATH: process.env.PATH ?? "" }

/** The numbers from 1 to `last`, a line each, as `seq` prints them: over a megabyte for 200,000. */
function numbers(last: number): string {
  let text = ""
  for (let n = 1; n <= last; n++) text += `${n}\n`
  return text
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** A taker's promise that never settles: the taker holds its chunk for good. */
const forGood = () => new Promise<void>(() => {})

/** A sink that keeps what it is handed, with the bound given, and whatever `each` does with a chunk first. */
function keeping(max: number, each?: (chunk: Uint8Array) => void | Promise<void>) {
  const chunks: Uint8Array[] = []
  const sink: ByteSink = {
    max,
    take(chunk) {
      chunks.push(chunk)
      return each?.(chunk)
    },
  }
  return { sink, text: () => Buffer.concat(chunks).toString("utf8"), count: () => chunks.length }
}

describe("the bytes a program prints", () => {
  test("are handed on whole and in order, and are not kept as text", async () => {
    const kept = keeping(10_000_000)
    const result = await exec(["seq", "1", "200000"], { env: ENV, bytes: kept.sink })
    const expected = numbers(200_000)
    expect(kept.text() === expected).toBe(true)
    expect(result).toEqual({ code: 0, stdout: "", stderr: "", bytes: expected.length })
  })

  test("wait for a slow taker, which is handed one chunk at a time", async () => {
    let busy = false
    let overlapped = false
    let begun = 0
    let done = 0
    const kept = keeping(10_000_000, async () => {
      if (busy) overlapped = true
      busy = true
      begun += 1
      await sleep(20)
      busy = false
      done += 1
    })
    const result = await exec(["seq", "1", "60000"], { env: ENV, bytes: kept.sink })
    expect(done).toBe(begun)
    expect(overlapped).toBe(false)
    expect(begun).toBeGreaterThan(1)
    const expected = numbers(60_000)
    expect(kept.text() === expected).toBe(true)
    expect(result).toEqual({ code: 0, stdout: "", stderr: "", bytes: expected.length })
  })

  test("count as whole only once the taker took the last of them, however long the program has been gone", async () => {
    const dir = mkdtempSync(join(tmpdir(), "exec-bytes-"))
    const through = join(dir, "the-program-is-through")
    try {
      let settled = false
      let settledWhileHeld: boolean | undefined
      // The program leaves a file as it ends. The taker holds the chunk until then, and well past the time a
      // call gives a program's outputs to close.
      const kept = keeping(1000, async () => {
        while (!existsSync(through)) await sleep(10)
        await sleep(500)
        settledWhileHeld = settled
      })
      const options = { env: ENV, bytes: kept.sink }
      const result = await exec(["sh", "-c", 'echo said; : > "$0"', through], options).finally(() => {
        settled = true
      })
      expect(settledWhileHeld).toBe(false)
      expect(result).toEqual({ code: 0, stdout: "", stderr: "", bytes: 5 })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("are handed on as they are, also where they are no text", async () => {
    const chunks: Uint8Array[] = []
    const sink = { max: 100, take: (chunk: Uint8Array) => void chunks.push(chunk) }
    const result = await exec(["printf", "\\377\\000\\201\\012"], { env: ENV, bytes: sink })
    expect([...Buffer.concat(chunks)]).toEqual([255, 0, 129, 10])
    expect(result.bytes).toBe(4)
  })

  test("may be as many as the bound, and not one more", async () => {
    const exactly = keeping(1000)
    const fits = await exec(["head", "-c", "1000", "/dev/zero"], { env: ENV, bytes: exactly.sink })
    expect(fits).toEqual({ code: 0, stdout: "", stderr: "", bytes: 1000 })
    const over = keeping(999)
    const passed = await exec(["head", "-c", "1000", "/dev/zero"], { env: ENV, bytes: over.sink })
    expect(passed.bytesLimit).toBe(true)
    expect(passed.bytes).toBeLessThan(1000)
  })

  test("leave the program's other output as text", async () => {
    const kept = keeping(1000)
    const result = await exec(["sh", "-c", "echo out; echo err >&2; exit 3"], { env: ENV, bytes: kept.sink })
    expect(kept.text()).toBe("out\n")
    expect(result).toEqual({ code: 3, stdout: "", stderr: "err\n", bytes: 4 })
  })

  test("stop the program once they pass the bound, and nothing past it is handed on", async () => {
    await withPidFile(async (file) => {
      const kept = keeping(100_000)
      const result = await exec(["sh", "-c", family(file, "exec yes")], { env: ENV, bytes: kept.sink, group: true })
      expect(result.bytesLimit).toBe(true)
      expect(result.signal).toBe("SIGKILL")
      expect(result.bytes).toBeLessThanOrEqual(100_000)
      expect(kept.text().length).toBe(result.bytes!)
      expect(await gone(await recordedPid(file), WAIT_MS)).toBe(true)
    })
  })

  test("stop the program when the taker throws, and the call fails with what it threw", async () => {
    for (const thrown of ["at once", "later"] as const) {
      await withPidFile(async (file) => {
        const full = new Error("the taker is full")
        const kept = keeping(10_000_000, () => {
          if (thrown === "at once") throw full
          return Promise.reject(full)
        })
        const options = { env: ENV, bytes: kept.sink, group: true as const }
        const error = await exec(["sh", "-c", family(file, "exec yes")], options).catch((e: unknown) => e)
        expect(error).toBe(full)
        expect(await gone(await recordedPid(file), WAIT_MS)).toBe(true)
      })
    }
  })
})

describe("a program that prints bytes and is stopped for another reason", () => {
  test("for what it printed beside them: the call does not wait for a taker that never returns", async () => {
    await withPidFile(async (file) => {
      // The program fills its other output only once the taker holds the first chunk, which it holds for good.
      const held = `${file}.held`
      const kept = keeping(10_000_000, () => {
        writeFileSync(held, "")
        return forGood()
      })
      const script = family(file, `echo out; while [ ! -e ${JSON.stringify(held)} ]; do :; done; exec yes >&2`)
      const options = { env: ENV, bytes: kept.sink, maxOutputBytes: 10_000, timeoutMs: 30_000, group: true as const }
      const started = Date.now()
      const result = await exec(["sh", "-c", script], options)
      expect(result.outputLimit).toBe(true)
      expect(result.timedOut).toBeUndefined()
      expect(result.incomplete).toBeUndefined()
      expect(Date.now() - started).toBeLessThan(10_000)
      expect(await gone(await recordedPid(file), WAIT_MS)).toBe(true)
    })
  })

  test("because the call was cancelled while a taker holds a chunk", async () => {
    await withPidFile(async (file) => {
      const controller = new AbortController()
      let holds = () => {}
      const holding = new Promise<void>((resolve) => {
        holds = resolve
      })
      const kept = keeping(10_000_000, () => {
        holds()
        return forGood()
      })
      const options = { env: ENV, bytes: kept.sink, signal: controller.signal, group: true as const }
      const pending = exec(["sh", "-c", family(file, "exec yes")], options).catch((e: unknown) => e)
      await holding
      controller.abort()
      expect(isAbortError(await pending)).toBe(true)
      expect(await gone(await recordedPid(file), WAIT_MS)).toBe(true)
    })
  })

  test("for what it printed beside them, and keeps that reason when the taker fails as the program is killed", async () => {
    await withPidFile(async (file) => {
      const held = `${file}.held`
      let fails: ((error: Error) => void) | undefined
      const kept = keeping(10_000_000, () => {
        writeFileSync(held, "")
        return new Promise<void>((_, reject) => {
          fails = reject
        })
      })
      // The taker fails at the kill, while it holds a chunk and before the program is known to be gone: a failure
      // that came to count there would reject the call.
      let failedWhileHeld = false
      const kill = process.kill
      process.kill = ((pid: number, signal?: string | number) => {
        failedWhileHeld = fails !== undefined
        fails?.(new Error("the taker gave up"))
        return kill.call(process, pid, signal)
      }) as typeof process.kill
      try {
        const script = family(file, `echo out; while [ ! -e ${JSON.stringify(held)} ]; do :; done; exec yes >&2`)
        const options = { env: ENV, bytes: kept.sink, maxOutputBytes: 10_000, timeoutMs: 30_000, group: true as const }
        const result = await exec(["sh", "-c", script], options)
        expect(failedWhileHeld).toBe(true)
        expect(result.outputLimit).toBe(true)
        expect(result.signal).toBe("SIGKILL")
      } finally {
        process.kill = kill
      }
      expect(await gone(await recordedPid(file), WAIT_MS)).toBe(true)
    })
  })

  test("because the taker failed on the last chunk, after the program had ended", async () => {
    const full = new Error("the taker is full")
    const kept = keeping(1000, async () => {
      await new Promise((resolve) => setTimeout(resolve, 100))
      throw full
    })
    const error = await exec(["sh", "-c", "echo said"], { env: ENV, bytes: kept.sink }).catch((e: unknown) => e)
    expect(error).toBe(full)
  })
})

describe("a time limit on a program that prints bytes", () => {
  test("stops a program that is still printing", async () => {
    const kept = keeping(Number.MAX_SAFE_INTEGER)
    const result = await exec(["yes"], { env: ENV, bytes: kept.sink, timeoutMs: 300, group: true })
    expect(result.timedOut).toBe(true)
    expect(result.signal).toBe("SIGKILL")
  })

  test("ends the wait for an output that something else keeps open after the program is gone", async () => {
    await withPidFile(async (file) => {
      // The shell exits at once. The sleeper holds the output open and never writes to it.
      const kept = keeping(1000)
      const started = Date.now()
      const options = { env: ENV, bytes: kept.sink, timeoutMs: 700, group: true as const }
      const result = await exec(["sh", "-c", family(file, "echo said; exit 0")], options)
      expect(result).toEqual({ code: 0, stdout: "", stderr: "", timedOut: true, bytes: 5 })
      expect(kept.text()).toBe("said\n")
      expect(Date.now() - started).toBeGreaterThanOrEqual(600)
      await recordedPid(file)
    })
  })

  test("is no matter to a program that ended with its output", async () => {
    const kept = keeping(1000)
    const result = await exec(["sh", "-c", "echo said"], { env: ENV, bytes: kept.sink, timeoutMs: 10_000 })
    expect(result).toEqual({ code: 0, stdout: "", stderr: "", bytes: 5 })
  })
})

describe("the runner and a program's bytes", () => {
  test("hands them on within the bound", async () => {
    const kept = keeping(1000)
    const result = await run(["sh", "-c", "echo said"], { env: ENV, timeoutMs: 10_000, bytes: kept.sink })
    expect(kept.text()).toBe("said\n")
    expect(result.bytes).toBe(5)
  })

  test("fails a program that gives more than the bound", async () => {
    const kept = keeping(50_000)
    const error = await run(["yes"], { env: ENV, timeoutMs: 30_000, bytes: kept.sink }).catch((e: unknown) => e)
    expect(isToolError(error) && error.code).toBe("upstream_error")
    expect((error as Error).message).toBe("yes gave more than the 50000 bytes it may.")
    expect(isToolError(error) && error.details).toEqual({ program: "yes", limit_bytes: 50_000 })
  })

  test("throws what a taker threw as it is, which says nothing of the program", async () => {
    const missing = Object.assign(new Error("the taker found no file of its own"), { code: "ENOENT" })
    const bytes = {
      max: 1000,
      take() {
        throw missing
      },
    }
    const error = await run(["sh", "-c", "echo said"], { env: ENV, timeoutMs: 10_000, bytes }).catch((e: unknown) => e)
    expect(error).toBe(missing)
    expect(isToolError(error)).toBe(false)
  })

  test("fails a program whose output did not end in time", async () => {
    await withPidFile(async (file) => {
      const kept = keeping(1000)
      const options = { env: ENV, timeoutMs: 700, bytes: kept.sink, name: "wrapper" }
      const error = await run(["sh", "-c", family(file, "exit 0")], options).catch((e: unknown) => e)
      expect((error as Error).message).toBe("wrapper did not finish within 1 s.")
      await recordedPid(file)
    })
  })
})
