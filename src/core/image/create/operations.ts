import { ToolError, type ErrorDetails } from "../../errors"
import { MAX_IMAGE_PIXELS, written } from "../../pixels/limits"
import type { FitMode, Place } from "../edit/fit"
import type { RemovalWay } from "../edit/remove"
import type { ScaleRule } from "../edit/weights"
import { EXACT_TOLERANCE, MIN_BOX_ALPHA } from "../schemas"
import type { ImageCreateInput } from "./schemas"

/** An operation as it is executed: what its kind takes, checked, with what a call left out filled in. */
export type Operation =
  | { op: "turn" }
  | { op: "crop"; x: number; y: number; width: number; height: number }
  | { op: "trim"; alpha_at_least: number }
  | {
      op: "fit"
      mode: "contain"
      width: number
      height: number
      place: Place
      fill: string
      rule: ScaleRule
    }
  | {
      op: "fit"
      mode: "cover"
      width: number
      height: number
      place: Place
      rule: ScaleRule
    }
  | {
      op: "fit"
      mode: "pad"
      width: number
      height: number
      place: Place
      fill: string
    }
  | { op: "remove"; color: string; tolerance: number; by: RemovalWay }
  | { op: "flatten"; color: string }

/** An operation as a call gives it. */
type GivenOperation = NonNullable<ImageCreateInput["operations"]>[number]

/** The fields of an operation beside its name, in the order a refusal looks at them. */
const FIELDS = [
  "x",
  "y",
  "width",
  "height",
  "alpha_at_least",
  "mode",
  "place",
  "fill",
  "rule",
  "color",
  "tolerance",
  "by",
] as const satisfies readonly (keyof GivenOperation)[]

/** One of {@link FIELDS}. */
type Field = (typeof FIELDS)[number]

/** What each kind of operation needs, and what else it takes where a call gives it. */
const TAKEN: Readonly<Record<GivenOperation["op"], { needs: readonly Field[]; may?: readonly Field[] }>> = {
  turn: { needs: [] },
  crop: { needs: ["x", "y", "width", "height"] },
  trim: { needs: [], may: ["alpha_at_least"] },
  fit: { needs: ["width", "height", "mode", "place"] },
  remove: { needs: ["color", "by"], may: ["tolerance"] },
  flatten: { needs: ["color"] },
}

/** What a fit needs by its mode, beside what every fit needs. */
const BY_MODE: Readonly<Record<FitMode, readonly Field[]>> = {
  contain: ["fill", "rule"],
  cover: ["rule"],
  pad: ["fill"],
}

/** The fields a fit takes or does not by its mode. */
const MODE_FIELDS: ReadonlySet<Field> = new Set(Object.values(BY_MODE).flat())

/** The refusal of an operation that cannot be executed, by its place in the call, counted from 1. */
function refused(place: number, op: Operation["op"], said: string, details: ErrorDetails = {}): ToolError {
  return new ToolError("invalid_argument", `Operation ${place} (${op}) ${said}`, {
    details: { operation: place, ...details },
  })
}

/** Refuses an operation that leaves out a field its kind needs, or gives one its kind does not take. */
function refuseFields(given: GivenOperation, place: number): void {
  const { op, mode } = given
  const byMode = op === "fit" && mode !== undefined ? BY_MODE[mode] : []
  const needed = [...TAKEN[op].needs, ...byMode]
  const where = (field: Field) => (op === "fit" && MODE_FIELDS.has(field) ? ` where its mode is \`${mode}\`` : "")
  const missing = FIELDS.find((field) => needed.includes(field) && given[field] === undefined)
  if (missing !== undefined) throw refused(place, op, `needs \`${missing}\`${where(missing)}.`, { argument: missing })
  const taken = [...needed, ...(TAKEN[op].may ?? [])]
  const extra = FIELDS.find((field) => given[field] !== undefined && !taken.includes(field))
  if (extra !== undefined) throw refused(place, op, `takes no \`${extra}\`${where(extra)}.`, { argument: extra })
}

/** An operation as it is executed, of one that gives the fields its kind takes. A color is written in lowercase. */
function executed(given: GivenOperation): Operation {
  const { op, x, y, width, height, alpha_at_least, mode, place, fill, rule, color, tolerance, by } = given
  switch (op) {
    case "turn":
      return { op }
    case "crop":
      return { op, x: x!, y: y!, width: width!, height: height! }
    case "trim":
      return { op, alpha_at_least: alpha_at_least ?? MIN_BOX_ALPHA }
    case "remove":
      return { op, color: color!.toLowerCase(), tolerance: tolerance ?? EXACT_TOLERANCE, by: by! }
    case "flatten":
      return { op, color: color!.toLowerCase() }
    case "fit": {
      const canvas = { width: width!, height: height!, place: place! }
      switch (mode!) {
        case "contain":
          return { op, mode: "contain", ...canvas, fill: fill!.toLowerCase(), rule: rule! }
        case "cover":
          return { op, mode: "cover", ...canvas, rule: rule! }
        case "pad":
          return { op, mode: "pad", ...canvas, fill: fill!.toLowerCase() }
      }
    }
  }
}

/** The operations of a call as they are executed, in the call's order. One that cannot be executed is refused. */
export function operationsOf(given: ImageCreateInput["operations"]): Operation[] {
  let turned = false
  return (given ?? []).map((one, index) => {
    const place = index + 1
    refuseFields(one, place)
    const operation = executed(one)
    if (operation.op === "fit" && operation.width * operation.height > MAX_IMAGE_PIXELS) {
      const said = `asks for a canvas of more than ${written(MAX_IMAGE_PIXELS)} pixels, the most an image holds.`
      throw refused(place, operation.op, said, { limit_pixels: MAX_IMAGE_PIXELS })
    }
    if (operation.op === "turn") {
      if (turned) {
        const said = "is the second turn of the call: a picture is turned by the orientation its file gives once."
        throw refused(place, operation.op, said)
      }
      turned = true
    }
    return operation
  })
}
