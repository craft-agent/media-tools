import { describe, expect, test } from "bun:test"
import { thrownBy } from "../edit/edit.testing"
import { operationsOf } from "./operations"
import type { AudioCreateInput } from "./schemas"

/** The operations as a call lists them. */
type Given = NonNullable<AudioCreateInput["operations"]>

/** What `operationsOf` refuses operations with. */
const refused = (given: Given) => thrownBy(() => operationsOf(given))

/** A fade with every field it needs. */
const FADE = { op: "fade", unit: "samples", direction: "in", length: 4, curve: "linear" } as const

describe("an operation that cannot be executed", () => {
  test.each<[given: Given[number], argument: string, said: string]>([
    [{ op: "range" }, "unit", "(range) needs `unit`."],
    [{ op: "pad", before: 1 }, "unit", "(pad) needs `unit`."],
    [{ op: "fade" }, "unit", "(fade) needs `unit`."],
    [{ op: "fade", unit: "samples" }, "direction", "(fade) needs `direction`."],
    [{ op: "fade", unit: "samples", direction: "in" }, "length", "(fade) needs `length`."],
    [{ op: "fade", unit: "samples", direction: "in", length: 1 }, "curve", "(fade) needs `curve`."],
    [{ op: "gain" }, "decibels", "(gain) needs `decibels`."],
    [{ op: "gain", unit: "samples" }, "decibels", "(gain) needs `decibels`."],
    [{ op: "level" }, "measure", "(level) needs `measure`."],
    [{ op: "level", measure: "peak" }, "target", "(level) needs `target`."],
    [{ op: "channels" }, "matrix", "(channels) needs `matrix`."],
    [{ op: "rate" }, "sample_rate", "(rate) needs `sample_rate`."],
    [{ op: "pitch" }, "semitones", "(pitch) needs `semitones`."],
    [{ op: "append" }, "path", "(append) needs `path`."],
    [{ op: "append", gap: 1 }, "path", "(append) needs `path`."],
    [{ op: "reverse", unit: "samples" }, "unit", "(reverse) takes no `unit`."],
    [{ op: "reverse", gap: 1, matrix: "mean" }, "matrix", "(reverse) takes no `matrix`."],
    [{ op: "range", unit: "samples", start: 1, before: 1 }, "before", "(range) takes no `before`."],
    [{ op: "pad", unit: "samples", start: 1 }, "start", "(pad) takes no `start`."],
    [{ ...FADE, decibels: 0 }, "decibels", "(fade) takes no `decibels`."],
    [{ op: "gain", decibels: 0, unit: "samples" }, "unit", "(gain) takes no `unit`."],
    [{ op: "channels", matrix: "mean", path: "b.wav" }, "path", "(channels) takes no `path`."],
    [{ op: "channels", matrix: "mean", stream: 0 }, "stream", "(channels) takes no `stream`."],
    [{ op: "append", path: "b.wav", start: 1 }, "start", "(append) takes no `start`."],
  ])("is %j, refused for its `%s`", (given, argument, said) => {
    expect(refused([{ op: "reverse" }, given])).toMatchObject({
      code: "invalid_argument",
      message: `Operation 2 ${said}`,
      details: { operation: 2, argument },
    })
  })

  test.each<[given: Given[number], argument: string, said: string]>([
    [{ op: "append", path: "b.wav", gap: 1 }, "unit", "(append) needs `unit` where it gives a `gap`."],
    [{ op: "append", path: "b.wav", gap: 0 }, "unit", "(append) needs `unit` where it gives a `gap`."],
    [{ op: "append", path: "b.wav", unit: "seconds" }, "unit", "(append) takes no `unit` where it gives no `gap`."],
    [
      { op: "range", unit: "seconds" },
      "start",
      "(range) gives neither `start` nor `end`: a range is given by at least one of them.",
    ],
    [
      { op: "range", unit: "seconds", start: 5, end: 3 },
      "end",
      "(range) ends at 3 and starts at 5: a range ends after it starts.",
    ],
    [
      { op: "range", unit: "samples", start: 2.5, end: 2.5 },
      "end",
      "(range) ends at 2.5 and starts at 2.5: a range ends after it starts.",
    ],
    [
      { op: "pad", unit: "seconds" },
      "before",
      "(pad) gives neither `before` nor `after`: silence is put before the sound, after it or both.",
    ],
    [
      { op: "range", unit: "samples", start: 1.5, end: 2.5 },
      "start",
      "(range) gives `start` in samples, and 1.5 is no whole number.",
    ],
    [{ op: "range", unit: "samples", end: 2.5 }, "end", "(range) gives `end` in samples, and 2.5 is no whole number."],
    [
      { op: "pad", unit: "samples", before: 0.5, after: 1.5 },
      "before",
      "(pad) gives `before` in samples, and 0.5 is no whole number.",
    ],
    [
      { op: "pad", unit: "samples", after: 1.5 },
      "after",
      "(pad) gives `after` in samples, and 1.5 is no whole number.",
    ],
    [{ ...FADE, length: 4.5 }, "length", "(fade) gives `length` in samples, and 4.5 is no whole number."],
    [
      { op: "append", path: "b.wav", unit: "samples", gap: 0.25 },
      "gap",
      "(append) gives `gap` in samples, and 0.25 is no whole number.",
    ],
    [
      { op: "level", measure: "true_peak", target: -1, max_true_peak: -1 },
      "max_true_peak",
      "(level) takes no `max_true_peak` where its measure is `true_peak`: its target is that ceiling.",
    ],
    [
      { op: "level", measure: "loudness", target: -70 },
      "target",
      "(level) gives -70 as the `target` of a loudness, which is over -70 LUFS, where the measure's gate lies, and at most 20.",
    ],
    [
      { op: "level", measure: "loudness", target: -75 },
      "target",
      "(level) gives -75 as the `target` of a loudness, which is over -70 LUFS, where the measure's gate lies, and at most 20.",
    ],
    [
      { op: "level", measure: "loudness", target: 20.01 },
      "target",
      "(level) gives 20.01 as the `target` of a loudness, which is over -70 LUFS, where the measure's gate lies, and at most 20.",
    ],
  ])("is %j, refused for what its `%s` comes to beside the rest", (given, argument, said) => {
    expect(refused([{ op: "reverse" }, given])).toMatchObject({
      code: "invalid_argument",
      message: `Operation 2 ${said}`,
      details: { operation: 2, argument },
    })
  })

  test.each<[given: Given[number]]>([
    [{ op: "level", measure: "loudness", target: -69.99 }],
    [{ op: "level", measure: "loudness", target: 20 }],
    [{ op: "level", measure: "peak", target: -200 }],
    [{ op: "level", measure: "true_peak", target: 100 }],
  ])("is not %j, whose target its measure takes", (given) => {
    expect(operationsOf([given])).toHaveLength(1)
  })
})

/** Each field of an operation beside its name, with a value the schema takes for it. */
const VALUES = {
  unit: "samples",
  start: 1,
  end: 2,
  before: 1,
  after: 1,
  direction: "in",
  length: 1,
  curve: "linear",
  decibels: 1,
  measure: "peak",
  target: -1,
  max_true_peak: -1,
  matrix: "mean",
  sample_rate: 44_100,
  semitones: 1,
  path: "b.wav",
  stream: 0,
  gap: 1,
} as const

/** The fields each operation takes, as the spec of the tool says, with one of its kind that can be executed. */
const TAKES: [given: Given[number], takes: (keyof typeof VALUES)[]][] = [
  [{ op: "range", unit: "samples", start: 1 }, ["unit", "start", "end"]],
  [{ op: "pad", unit: "samples", before: 1 }, ["unit", "before", "after"]],
  [FADE, ["unit", "direction", "length", "curve"]],
  [{ op: "gain", decibels: 0 }, ["decibels"]],
  [{ op: "level", measure: "peak", target: -1 }, ["measure", "target", "max_true_peak"]],
  [{ op: "reverse" }, []],
  [{ op: "channels", matrix: "mean" }, ["matrix"]],
  [{ op: "rate", sample_rate: 44_100 }, ["sample_rate"]],
  [{ op: "pitch", semitones: -3.5 }, ["semitones"]],
  [{ op: "append", path: "b.wav" }, ["path", "stream", "gap", "unit"]],
]

/** Every field an operation does not take, beside an operation of its kind. */
const NOT_TAKEN = TAKES.flatMap(([given, takes]) =>
  (Object.keys(VALUES) as (keyof typeof VALUES)[])
    .filter((field) => !takes.includes(field))
    .map((field) => [given.op, field, { ...given, [field]: VALUES[field] }] as const),
)

describe("a field an operation does not take", () => {
  test.each(NOT_TAKEN)("is refused: `%s` with `%s`", (op, field, given) => {
    expect(refused([given])).toMatchObject({
      code: "invalid_argument",
      message: `Operation 1 (${op}) takes no \`${field}\`.`,
      details: { operation: 1, argument: field },
    })
  })
})

describe("the operations of a call as they are executed", () => {
  test("have what a call left out filled in, and no key without a value, in one order", () => {
    const operations = operationsOf([
      { op: "range", end: 3, unit: "seconds" },
      { op: "range", unit: "samples", start: 2 },
      { op: "pad", unit: "seconds", before: 0.5 },
      { op: "pad", unit: "samples", after: 7 },
      { curve: "half_cosine", length: 0.5, direction: "out", unit: "seconds", op: "fade" },
      { op: "gain", decibels: 0 },
      { op: "reverse" },
      { op: "channels", matrix: "copy" },
      { op: "append", path: "b.wav" },
      { gap: 0.25, unit: "seconds", stream: 0, path: "c.wav", op: "append" },
      { target: -1, measure: "peak", op: "level" },
      { max_true_peak: -1, target: -16, measure: "loudness", op: "level" },
      { sample_rate: 44_100, op: "rate" },
      { semitones: 0, op: "pitch" },
    ])
    expect(operations).toStrictEqual([
      { op: "range", unit: "seconds", end: 3 },
      { op: "range", unit: "samples", start: 2 },
      { op: "pad", unit: "seconds", before: 0.5, after: 0 },
      { op: "pad", unit: "samples", before: 0, after: 7 },
      { op: "fade", direction: "out", unit: "seconds", length: 0.5, curve: "half_cosine" },
      { op: "gain", decibels: 0 },
      { op: "reverse" },
      { op: "channels", matrix: "copy" },
      { op: "append", path: "b.wav", gap: 0 },
      { op: "append", path: "c.wav", stream: 0, unit: "seconds", gap: 0.25 },
      { op: "level", measure: "peak", target: -1 },
      { op: "level", measure: "loudness", target: -16, max_true_peak: -1 },
      { op: "rate", sample_rate: 44_100 },
      { op: "pitch", semitones: 0 },
    ])
    expect(Object.keys(operations[4]!)).toEqual(["op", "direction", "unit", "length", "curve"])
    expect(Object.keys(operations[9]!)).toEqual(["op", "path", "stream", "unit", "gap"])
    expect(operationsOf(undefined)).toEqual([])
  })

  test("keep a fraction of a second, which is no fraction of a sample to refuse", () => {
    expect(operationsOf([{ op: "range", unit: "seconds", start: 1.5, end: 2.5 }])).toHaveLength(1)
  })
})
