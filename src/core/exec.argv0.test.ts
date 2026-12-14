import { describe, expect, test } from "bun:test"
import { exec } from "./exec"
import { run } from "./runner"

const ENV = { PATH: process.env.PATH ?? "" }

/** A shell that prints the name it was started under. */
const SAYS_ITS_NAME = ["/bin/sh", "-c", 'echo "$0"']

describe("the name a program is told it was started under", () => {
  test("is its path unless another is given", async () => {
    expect((await exec(SAYS_ITS_NAME, { env: ENV })).stdout).toBe("/bin/sh\n")
  })

  test("is the one exec is given, while the program's path is what is started", async () => {
    expect((await exec(SAYS_ITS_NAME, { env: ENV, argv0: "ffmpeg" })).stdout).toBe("ffmpeg\n")
  })

  test("is the one the runner is given", async () => {
    const result = await run(SAYS_ITS_NAME, { env: ENV, timeoutMs: 10_000, argv0: "ffprobe" })
    expect(result.stdout).toBe("ffprobe\n")
  })
})
