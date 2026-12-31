import { ToolError } from "../../errors"
import type { Curve } from "../edit/curves"
import type { LevelMeasure } from "../edit/level"
import type { Matrix } from "../edit/matrices"
import { ABSOLUTE_GATE } from "../loudness"
import { MAX_LOUDNESS_TARGET, MIN_LOUDNESS_TARGET, type AudioCreateInput, type DIRECTIONS, type UNITS } from "./schemas"

/** One of {@link UNITS}. */
export type Unit = (typeof UNITS)[number]

/** One of {@link DIRECTIONS}. */
export type Direction = (typeof DIRECTIONS)[number]

/** An operation as it is executed: what its kind takes, checked, with what a call left out filled in. */
export type Operation =
  | { op: "range"; unit: Unit; start?: number; end?: number }
  | { op: "pad"; unit: Unit; before: number; after: number }
  | {
      op: "fade"
      direction: Direction
      unit: Unit
      length: number
      curve: Curve
    }
  | { op: "gain"; decibels: number }
  | { op: "level"; measure: LevelMeasure; target: number; max_true_peak?: number }
  | { op: "reverse" }
  | { op: "channels"; matrix: Matrix }
  | { op: "rate"; sample_rate: number }
  | { op: "pitch"; semitones: number }
  | { op: "speed"; factor: number }
  | { op: "loop"; unit: Unit; length: number; crossfade: number; curve?: Curve }
  | { op: "append"; path: string; stream?: number; unit?: Unit; gap: number }

/** An operation as a call gives it. */
type GivenOperation = NonNullable<AudioCreateInput["operations"]>[number]

/** The fields of an operation beside its name, in the order a refusal looks at them. */
const FIELDS = [
  "unit",
  "start",
  "end",
  "before",
  "after",
  "direction",
  "length",
  "curve",
  "decibels",
  "measure",
  "target",
  "max_true_peak",
  "matrix",
  "sample_rate",
  "semitones",
  "factor",
  "crossfade",
  "path",
  "stream",
  "gap",
] as const satisfies readonly (keyof GivenOperation)[]

/** One of {@link FIELDS}. */
type Field = (typeof FIELDS)[number]

/** What each kind of operation needs, and what else it takes where a call gives it. */
const TAKEN: Readonly<Record<GivenOperation["op"], { needs: readonly Field[]; may?: readonly Field[] }>> = {
  range: { needs: ["unit"], may: ["start", "end"] },
  pad: { needs: ["unit"], may: ["before", "after"] },
  fade: { needs: ["unit", "direction", "length", "curve"] },
  gain: { needs: ["decibels"] },
  level: { needs: ["measure", "target"], may: ["max_true_peak"] },
  reverse: { needs: [] },
  channels: { needs: ["matrix"] },
  rate: { needs: ["sample_rate"] },
  pitch: { needs: ["semitones"] },
  speed: { needs: ["factor"] },
  loop: { needs: ["unit", "length"], may: ["crossfade", "curve"] },
  append: { needs: ["path"], may: ["unit", "stream", "gap"] },
}

/** The fields that are a place or a length, which `unit` says the unit of. */
const MEASURES = ["start", "end", "before", "after", "length", "crossfade", "gap"] as const satisfies readonly Field[]

/** The refusal of an operation that cannot be executed, by its place in the call, counted from 1, and its field. */
function refused(place: number, op: Operation["op"], argument: Field, said: string): ToolError {
  return new ToolError("invalid_argument", `Operation ${place} (${op}) ${said}`, {
    details: { operation: place, argument },
  })
}

/** Refuses an operation that leaves out a field its kind needs, or gives one its kind does not take. */
function refuseFields(given: GivenOperation, place: number): void {
  const { op } = given
  const { needs, may = [] } = TAKEN[op]
  const missing = FIELDS.find((field) => needs.includes(field) && given[field] === undefined)
  if (missing !== undefined) throw refused(place, op, missing, `needs \`${missing}\`.`)
  const extra = FIELDS.find((field) => given[field] !== undefined && !needs.includes(field) && !may.includes(field))
  if (extra !== undefined) throw refused(place, op, extra, `takes no \`${extra}\`.`)
}

/** Refuses an operation whose kind takes the fields it gives, where they do not fit one another. */
function refuseValues(given: GivenOperation, place: number): void {
  const { op, unit, start, end, before, after, gap, measure, target, max_true_peak, crossfade, curve } = given
  if (op === "loop") {
    const crossfaded = crossfade !== undefined && crossfade > 0
    if (crossfaded && curve === undefined) {
      throw refused(place, op, "curve", "needs `curve` where it gives a `crossfade`.")
    }
    if (!crossfaded && curve !== undefined) {
      throw refused(place, op, "curve", "takes no `curve` where it gives no `crossfade`.")
    }
  }
  if (op === "level") {
    if (measure === "true_peak" && max_true_peak !== undefined) {
      const said = "takes no `max_true_peak` where its measure is `true_peak`: its target is that ceiling."
      throw refused(place, op, "max_true_peak", said)
    }
    if (measure === "loudness" && (target! < MIN_LOUDNESS_TARGET || target! > MAX_LOUDNESS_TARGET)) {
      const range = `over ${ABSOLUTE_GATE} LUFS, where the measure's gate lies, and at most ${MAX_LOUDNESS_TARGET}`
      throw refused(place, op, "target", `gives ${target} as the \`target\` of a loudness, which is ${range}.`)
    }
  }
  if (op === "append") {
    if (gap !== undefined && unit === undefined) {
      throw refused(place, op, "unit", "needs `unit` where it gives a `gap`.")
    }
    if (gap === undefined && unit !== undefined) {
      throw refused(place, op, "unit", "takes no `unit` where it gives no `gap`.")
    }
  }
  if (op === "range") {
    if (start === undefined && end === undefined) {
      const said = "gives neither `start` nor `end`: a range is given by at least one of them."
      throw refused(place, op, "start", said)
    }
    if (start !== undefined && end !== undefined && end <= start) {
      throw refused(place, op, "end", `ends at ${end} and starts at ${start}: a range ends after it starts.`)
    }
  }
  if (op === "pad" && before === undefined && after === undefined) {
    const said = "gives neither `before` nor `after`: silence is put before the sound, after it or both."
    throw refused(place, op, "before", said)
  }
  if (unit !== "samples") return
  const part = MEASURES.find((field) => given[field] !== undefined && !Number.isInteger(given[field]))
  if (part !== undefined) {
    throw refused(place, op, part, `gives \`${part}\` in samples, and ${given[part]} is no whole number.`)
  }
}

/** An operation as it is executed, of one that gives the fields its kind takes. */
function executed(given: GivenOperation): Operation {
  const { op, unit, start, end, before, after, direction, length, curve, decibels, matrix, path, stream, gap } = given
  const { measure, target, max_true_peak, sample_rate, semitones, factor, crossfade } = given
  switch (op) {
    case "range":
      return { op, unit: unit!, ...(start === undefined ? {} : { start }), ...(end === undefined ? {} : { end }) }
    case "pad":
      return { op, unit: unit!, before: before ?? 0, after: after ?? 0 }
    case "fade":
      return { op, direction: direction!, unit: unit!, length: length!, curve: curve! }
    case "gain":
      return { op, decibels: decibels! }
    case "level":
      return { op, measure: measure!, target: target!, ...(max_true_peak === undefined ? {} : { max_true_peak }) }
    case "reverse":
      return { op }
    case "channels":
      return { op, matrix: matrix! }
    case "rate":
      return { op, sample_rate: sample_rate! }
    case "pitch":
      return { op, semitones: semitones! }
    case "speed":
      return { op, factor: factor! }
    case "loop":
      return {
        op,
        unit: unit!,
        length: length!,
        crossfade: crossfade ?? 0,
        ...(curve === undefined ? {} : { curve }),
      }
    case "append":
      return {
        op,
        path: path!,
        ...(stream === undefined ? {} : { stream }),
        ...(unit === undefined ? {} : { unit }),
        gap: gap ?? 0,
      }
  }
}

/** The operations of a call as they are executed, in the call's order. One that cannot be executed is refused. */
export function operationsOf(given: AudioCreateInput["operations"]): Operation[] {
  return (given ?? []).map((one, index) => {
    const place = index + 1
    refuseFields(one, place)
    refuseValues(one, place)
    return executed(one)
  })
}
