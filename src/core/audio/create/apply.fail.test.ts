import { describe, expect, test } from "bun:test"
import { ToolError } from "../../errors"
import { failureOf, soundOf } from "../edit/edit.testing"
import { applied, atOperation } from "./apply"
import { NONE, ramp, run, type Given } from "./create.testing"
import type { Operation } from "./operations"

describe("an operation that fails", () => {
  const short = () => soundOf(1, ramp(4))

  test.each<[given: Given[number], said: string, details: object]>([
    [
      { op: "range", unit: "samples", start: 5 },
      "(range): The range holds no sample: it starts at sample 5, and the sound has 4.",
      { frames: 4 },
    ],
    [
      { op: "fade", unit: "seconds", direction: "in", length: 0.000001, curve: "linear" },
      "(fade): The fade holds no sample: a fade takes at least one.",
      {},
    ],
    [
      { op: "channels", matrix: "mean" },
      "(channels): The matrix mean makes one channel of two, and the sound has 1 channel, which it does not name.",
      { channels: 1 },
    ],
  ])("is refused with its place and name: %j", async (given, said, details) => {
    expect(await failureOf(run(short(), [{ op: "reverse" }, given]))).toMatchObject({
      code: "invalid_argument",
      message: `Operation 2 ${said}`,
      details: { operation: 2, ...details },
    })
  })

  test("is so where the joining is refused, keeping the details", async () => {
    const joined = () => ({ sound: { ...soundOf(1, [0.5]), rate: 44_100 }, source: 1 })
    const failure = await failureOf(run(short(), [{ op: "append", path: "b.wav" }], { joined }))
    expect(failure).toMatchObject({
      code: "invalid_argument",
      message:
        "Operation 1 (append): The sound to append has 44,100 samples a second in 1 channel, and the one it follows 48,000 in 1: nothing is resampled or mixed down that a call did not ask for.",
      details: { operation: 1, sample_rate: [48_000, 44_100], channels: [1, 1] },
    })
  })

  test("is worded with the place and the name of its operation, keeping its code", () => {
    const refusal = new ToolError("not_found", "No such file.")
    expect(atOperation(4, "append", refusal)).toMatchObject({
      code: "not_found",
      message: "Operation 4 (append): No such file.",
      details: { operation: 4 },
      cause: refusal,
    })
  })

  test("passes as it is where it is no refusal of an argument", async () => {
    const fade = { op: "fade", direction: "up", unit: "samples", length: 1, curve: "linear" } as unknown as Operation
    expect(await failureOf(applied(short(), [fade], NONE))).toMatchObject({
      code: "internal_error",
      message: "A fade runs in or out.",
    })
  })

  test.each([
    new ToolError("invalid_argument", "No such stream."),
    new ToolError("not_found", "No such file."),
    new Error("Something else."),
  ])("is not worded of what `joined` throws, which passes as it is: %s", async (thrown) => {
    const joined = () => Promise.reject(thrown)
    expect(await failureOf(run(short(), [{ op: "append", path: "b.wav" }], { joined }))).toBe(thrown)
  })

  test("is not run where `before` stops it, and what it throws passes as it is", async () => {
    const thrown = new ToolError("invalid_argument", "Stop here.")
    const sound = short()
    const before = (place: number) => {
      if (place === 2) throw thrown
    }
    const failure = await failureOf(run(sound, [{ op: "reverse" }, { op: "reverse" }], { ...NONE, before }))
    expect(failure).toBe(thrown)
    expect([...sound.samples]).toEqual(ramp(4).reverse())
  })
})
