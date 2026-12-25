import { ToolError } from "../../errors"
import type { Curve } from "../edit/curves"
import type { Matrix } from "../edit/matrices"
import type { AudioCreateInput, DIRECTIONS, UNITS } from "./schemas"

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
  | { op: "reverse" }
  | { op: "channels"; matrix: Matrix }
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
  "matrix",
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
  reverse: { needs: [] },
  channels: { needs: ["matrix"] },
  append: { needs: ["path"], may: ["unit", "stream", "gap"] },
}

/** The fields that are a place or a length, which `unit` says the unit of. */
const MEASURES = ["start", "end", "before", "after", "length", "gap"] as const satisfies readonly Field[]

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
  const { op, unit, start, end, before, after, gap } = given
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
  switch (op) {
    case "range":
      return { op, unit: unit!, ...(start === undefined ? {} : { start }), ...(end === undefined ? {} : { end }) }
    case "pad":
      return { op, unit: unit!, before: before ?? 0, after: after ?? 0 }
    case "fade":
      return { op, direction: direction!, unit: unit!, length: length!, curve: curve! }
    case "gain":
      return { op, decibels: decibels! }
    case "reverse":
      return { op }
    case "channels":
      return { op, matrix: matrix! }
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
