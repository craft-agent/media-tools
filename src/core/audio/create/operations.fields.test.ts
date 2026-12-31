import { describe, expect, test } from "bun:test"
import { FADE, refused, type Given } from "./create.testing"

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
  factor: 1.5,
  crossfade: 1,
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
  [{ op: "speed", factor: 1.5 }, ["factor"]],
  [{ op: "loop", unit: "samples", length: 8 }, ["unit", "length", "crossfade", "curve"]],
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
