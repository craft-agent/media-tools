import { describe, expect, test } from "bun:test"
import { END_SIGNALS, exitCodeOf, exitOnEndSignals } from "./end-signals"

describe("a process that is asked to end", () => {
  test("exits with the code a shell gives for the signal", () => {
    const listeners = new Map<string, () => void>()
    const exits: number[] = []
    exitOnEndSignals({
      once: (signal, listener) => listeners.set(signal, listener),
      exit: (code) => exits.push(code),
    })
    expect([...listeners.keys()]).toEqual([...END_SIGNALS])
    for (const signal of END_SIGNALS) listeners.get(signal)!()
    expect(exits).toEqual([143, 130, 129])
  })

  test("is given the numbers of this system's signals", () => {
    expect(exitCodeOf("SIGTERM")).toBe(128 + 15)
    expect(exitCodeOf("SIGINT")).toBe(128 + 2)
    expect(exitCodeOf("SIGHUP")).toBe(128 + 1)
  })
})
