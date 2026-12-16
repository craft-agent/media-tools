import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { closeSync, mkdtempSync, openSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { exec } from "./exec"
import { run } from "./runner"

const ENV = { PATH: process.env.PATH ?? "" }

let dir: string
/** Two open files, which hold "first" and "second". */
let first: number
let second: number

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "exec-files-"))
  writeFileSync(join(dir, "first"), "first")
  writeFileSync(join(dir, "second"), "second")
  first = openSync(join(dir, "first"), "r")
  second = openSync(join(dir, "second"), "r")
})

afterEach(() => {
  closeSync(first)
  closeSync(second)
  rmSync(dir, { recursive: true, force: true })
})

describe("the open files a program is handed", () => {
  test("are its descriptors 3 and 4, in the order given", async () => {
    const result = await exec(["sh", "-c", "cat <&4; cat <&3"], { env: ENV, files: [first, second] })
    expect(result).toEqual({ code: 0, stdout: "secondfirst", stderr: "" })
  })

  test("are read by the names those descriptors have", async () => {
    const result = await exec(["cat", "/dev/fd/3", "/dev/fd/4"], { env: ENV, files: [first, second] })
    expect(result.stdout).toBe("firstsecond")
  })

  test("are none unless given: the program has no descriptor 3", async () => {
    const result = await exec(["cat", "/dev/fd/3"], { env: ENV })
    expect(result.code).not.toBe(0)
    expect(result.stdout).toBe("")
  })

  test("reach a program the runner starts", async () => {
    const result = await run(["cat", "/dev/fd/3"], { env: ENV, timeoutMs: 10_000, files: [second] })
    expect(result.stdout).toBe("second")
  })
})
