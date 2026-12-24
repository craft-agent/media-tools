import { decimalOf } from "../../decimal"
import { ToolError } from "../../errors"
import { AS_STORED } from "../../file/container/header"
import type { Orientation } from "../../file/picture/types"
import type { Rgba } from "../../pixels/rgba"
import { cropped, trimmed } from "../edit/crop"
import { fitted, type Fill, type Fit } from "../edit/fit"
import { flattened } from "../edit/flatten"
import { EditRefusal } from "../edit/refusal"
import { removed } from "../edit/remove"
import { shown } from "../edit/turn"
import { parseHex } from "../hex"
import type { Operation } from "./operations"
import type { ImageCreateOutput } from "./schemas"

/** What an operation did, as a result gives it: the operation as executed, the size it left, and what it found. */
export type RanOperation = ImageCreateOutput["operations"][number]

/** The decimals a scale is kept to. */
const SCALE_DIGITS = 6

/** What fills a canvas, as the fit takes it. */
function fillOf(fill: string): Fill {
  return fill === "transparent" ? fill : parseHex(fill)
}

/** A fit operation as the edit takes it. */
function fitOf(operation: Extract<Operation, { op: "fit" }>): Fit {
  const { width, height, place } = operation
  const canvas = { width, height }
  switch (operation.mode) {
    case "contain":
      return { mode: "contain", canvas, place, fill: fillOf(operation.fill), rule: operation.rule }
    case "cover":
      return { mode: "cover", canvas, place, rule: operation.rule }
    case "pad":
      return { mode: "pad", canvas, place, fill: fillOf(operation.fill) }
  }
}

/** One operation applied to a picture: the picture it gives, and what it did. */
function ranOn(pixels: Rgba, operation: Operation, orientation: Orientation): { pixels: Rgba; ran: RanOperation } {
  switch (operation.op) {
    case "turn": {
      const made = shown(pixels, orientation)
      const { mirror, turn } = orientation
      return { pixels: made, ran: { op: operation.op, mirror, turn, width: made.width, height: made.height } }
    }
    case "crop":
      return { pixels: cropped(pixels, operation), ran: { ...operation } }
    case "trim": {
      const { pixels: made, box } = trimmed(pixels, operation.alpha_at_least)
      return { pixels: made, ran: { ...operation, box, width: made.width, height: made.height } }
    }
    case "fit": {
      const { pixels: made, mapping } = fitted(pixels, fitOf(operation))
      const { scaled, x, y, filled } = mapping
      return {
        pixels: made,
        ran: {
          op: operation.op,
          mode: operation.mode,
          place: operation.place,
          ...("fill" in operation ? { fill: operation.fill } : {}),
          ...("rule" in operation ? { rule: operation.rule } : {}),
          width: made.width,
          height: made.height,
          scaled,
          scale_x: decimalOf(BigInt(scaled.width), BigInt(pixels.width), SCALE_DIGITS),
          scale_y: decimalOf(BigInt(scaled.height), BigInt(pixels.height), SCALE_DIGITS),
          x,
          y,
          filled,
          outside: mapping.cut,
        },
      }
    }
    case "remove": {
      const { color, tolerance, by } = operation
      const { pixels: made, counts } = removed(pixels, { color: parseHex(color), tolerance, by })
      const gone = by === "key" ? counts.matched : counts.reached
      return {
        pixels: made,
        ran: { ...operation, ...counts, removed: gone, width: made.width, height: made.height },
      }
    }
    case "flatten": {
      const made = flattened(pixels, parseHex(operation.color))
      return { pixels: made, ran: { ...operation, width: made.width, height: made.height } }
    }
  }
}

/**
 * A picture with the operations of a call applied to it in their order, and what each did. `before` is called
 * before each operation with its place, counted from 1, and is waited for: what it throws stops the operations.
 * An operation the picture at its step refuses is a mistake of the call. No picture is written to.
 */
export async function applied(
  pixels: Rgba,
  operations: readonly Operation[],
  orientation: Orientation | undefined,
  before?: (place: number) => void | Promise<void>,
): Promise<{ pixels: Rgba; ran: RanOperation[] }> {
  const ran: RanOperation[] = []
  for (const [index, operation] of operations.entries()) {
    const place = index + 1
    await before?.(place)
    try {
      const step = ranOn(pixels, operation, orientation ?? AS_STORED)
      // The picture that was replaced is held no longer.
      pixels = step.pixels
      ran.push(step.ran)
    } catch (error) {
      if (!(error instanceof EditRefusal)) throw error
      throw new ToolError("invalid_argument", `Operation ${place} (${operation.op}): ${error.message}`, {
        details: { operation: place, ...error.details },
      })
    }
  }
  return { pixels, ran }
}
