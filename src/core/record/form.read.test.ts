import { describe, expect, test } from "bun:test"
import { MAX_PROBLEMS, MAX_RECORD_DEPTH, MAX_RECORD_VALUES, readRecord } from "./form"
import { problems, record } from "./form.testing"

/** The most characters of each part of a problem, as the form cuts it. */
const MAX_TOLD = 200

describe("a value that is read as a record", () => {
  /** `levels` lists, each in the one before it. */
  const nested = (levels: number): unknown => {
    let value: unknown = 0
    for (let level = 0; level < levels; level++) value = [value]
    return value
  }

  test("is answered whatever it is, and never thrown on", () => {
    for (const value of [undefined, null, 7, "a record", [], [record()], () => record()]) {
      expect(problems(value)).not.toEqual([])
    }
  })

  test("is none where it nests deeper than a record does, however deep", () => {
    // The record is one level and its arguments a second, so an argument has the levels that are left.
    const left = MAX_RECORD_DEPTH - 2
    expect(problems(record({ arguments: { deep: nested(left) } }))).toEqual([])
    expect(problems(record({ arguments: { deep: nested(left + 1) } }))).toEqual([""])
    expect(problems(record({ measures: { deep: nested(left + 1) } }))).toEqual([""])
    // A value this deep overflows a walk that calls itself for every level.
    const read = readRecord(record({ arguments: { deep: nested(200_000) } }))
    expect(read).toEqual({ problems: [{ at: "", problem: expect.stringContaining("nests deeper") }] })
    expect(problems(nested(200_000))).toEqual([""])
  })

  test("is none where it names something __proto__, which a reader would lose", () => {
    const hidden = JSON.parse('{"source": 0, "__proto__": {"file": "a.png"}}')
    expect(Object.keys(hidden)).toEqual(["source", "__proto__"])
    expect(problems(record({ arguments: { path: hidden } }))).toEqual(["arguments.path"])
    expect(problems(record({ measures: JSON.parse('{"__proto__": 1}') }))).toEqual(["measures"])
    expect(problems(JSON.parse('{"__proto__": {}}'))).toEqual([""])
    // Other names an object has of its own are names like any other.
    expect(problems(record({ arguments: { constructor: 1, prototype: { toString: "x" } } }))).toEqual([])
  })

  test("is none where it holds more values than a record does, wherever they are", () => {
    // The fixture holds some forty values of its own, so this many more stay within what a record holds.
    const zeros = (count: number): number[] => Array.from({ length: count }, () => 0)
    expect(problems(record({ arguments: { many: zeros(MAX_RECORD_VALUES - 100) } }))).toEqual([])
    const over = readRecord(record({ arguments: { many: zeros(MAX_RECORD_VALUES) } }))
    expect(over).toEqual({ problems: [{ at: "", problem: expect.stringContaining("holds more values") }] })
    // What a record of 1,048,576 bytes can hold at most, in a part where every value is wrong.
    const wide = { what: "sheet", reason: "build_lacks", lacks: zeros(500_000) }
    expect(problems(record({ failed: [wide] }))).toEqual([""])
    expect(
      problems(record({ measures: Object.fromEntries(zeros(500_000).map((_, at) => [`k${at}`, "a/b"])) })),
    ).toEqual([""])
  })

  test("is told by its first problems, each in a few words, however many and however long they are", () => {
    // Every value is wrong, under a key far longer than a problem is told in.
    const key = "k".repeat(20_000)
    const many = Object.fromEntries(Array.from({ length: 5_000 }, (_, at) => [`${key}${at}`, { [key]: "a/b" }]))
    const read = readRecord(record({ measures: many }))
    const told = "problems" in read ? read.problems : []
    expect(told).toHaveLength(MAX_PROBLEMS)
    for (const { at, problem } of told) {
      expect(at.length).toBeLessThanOrEqual(MAX_TOLD)
      expect(problem.length).toBeLessThanOrEqual(MAX_TOLD)
    }
    const wrong = Array.from({ length: 2_000 }, () => ({ what: "The sheet", reason: 1, [key]: 0 }))
    const listed = readRecord(record({ failed: wrong }))
    expect("problems" in listed ? listed.problems.length : 0).toBe(MAX_PROBLEMS)
  })

  test("is told in no more time for a key of nearly all the bytes a record takes, above every problem", () => {
    // One key of 900,000 characters, each of two units, leads to a hundred texts that are wrong.
    const key = "𝄞".repeat(450_000)
    const started = Date.now()
    const read = readRecord(record({ measures: { [key]: Array.from({ length: 100 }, () => "a/b") } }))
    const told = "problems" in read ? read.problems : []
    expect(told).toHaveLength(MAX_PROBLEMS)
    expect(told[0]!.at.startsWith("measures.𝄞𝄞")).toBe(true)
    // A character of the key is two units, and a part is cut by characters.
    for (const { at } of told) expect(at.length).toBeLessThanOrEqual(2 * MAX_TOLD)
    expect(Date.now() - started).toBeLessThan(2000)
  })

  test("is told where it is wrong to the last key, or with a mark that the place was cut", () => {
    const at = (key: string): string => {
      const read = readRecord(record({ measures: { [key]: { note: "a/b" } } }))
      return "problems" in read ? read.problems[0]!.at : ""
    }
    // A key of two units to a character, short enough for the place to be told whole.
    expect(at("𝄞".repeat(100))).toBe(`measures.${"𝄞".repeat(100)}.note`)
    // A longer one is cut, and so is the place: neither ends as if nothing lay below it.
    const cut = at("𝄞".repeat(300))
    expect(Array.from(cut)).toHaveLength(MAX_TOLD)
    expect(cut.endsWith("…")).toBe(true)
    const hidden = JSON.parse(`{"${"k".repeat(300)}": {"__proto__": 1}}`)
    const read = readRecord(record({ measures: hidden }))
    expect("problems" in read ? read.problems[0]!.at : "").toBe(`measures.${"k".repeat(190)}…`)
  })

  test("is answered, never thrown on, also where looking at it throws", () => {
    const thrower = Object.defineProperty({}, "tool", {
      enumerable: true,
      get() {
        throw new Error("not to be read")
      },
    })
    expect(readRecord(thrower)).toEqual({
      problems: [{ at: "", problem: "The record could not be read as a record." }],
    })
  })
})
