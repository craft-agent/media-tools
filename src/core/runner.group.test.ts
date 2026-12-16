import { describe, expect, test } from "bun:test"
import { isToolError } from "./errors"
import { WAIT_MS, family, gone, recordedPid, withPidFile } from "./processes.testing"
import { run } from "./runner"

const PATH = process.env.PATH ?? ""

describe("run and what a program started", () => {
  test("a program past the time limit is stopped with the program it started", async () => {
    await withPidFile(async (file) => {
      // The shell starts the sleeper as a program of its own and waits for it, as a wrapper script would.
      const error = await run(["sh", "-c", family(file)], { env: { PATH }, timeoutMs: 1500, name: "wrapper" }).catch(
        (e: unknown) => e,
      )
      expect(isToolError(error) && error.code).toBe("upstream_error")
      expect((error as Error).message).toBe("wrapper did not finish within 2 s.")
      expect(await gone(await recordedPid(file), WAIT_MS)).toBe(true)
    })
  })

  test("a program that prints past the bound is stopped with the program it started", async () => {
    await withPidFile(async (file) => {
      const options = { env: { PATH }, timeoutMs: 30_000, maxOutputBytes: 10_000, name: "wrapper" }
      const error = await run(["sh", "-c", family(file, "exec yes")], options).catch((e: unknown) => e)
      expect(isToolError(error) && error.details).toEqual({ program: "wrapper", limit_bytes: 10_000 })
      expect(await gone(await recordedPid(file), WAIT_MS)).toBe(true)
    })
  })
})
