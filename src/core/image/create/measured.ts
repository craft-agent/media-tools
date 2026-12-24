import type { WrittenFile } from "../../output/writer"
import type { Rgba } from "../../pixels/rgba"
import { DEFAULT_LIMIT, type Cut } from "../../result"
import { measureAlpha } from "../alpha"
import { keyColorsOf } from "../measures"
import type { Operation } from "./operations"
import { FILE_KEY_PLACES, type ImageCreateOutput } from "./schemas"

/** What a result gives of the written file beside its name, its path, its size and its hash. */
export type FileFacts = Omit<ImageCreateOutput["files"][number], keyof WrittenFile>

/** A file of a call that is ready to be written: its bytes, and what was taken of it. */
export type Made = { bytes: Uint8Array; facts: FileFacts }

/** Each color and tolerance the removals of a call name, in the call's order and each pair once. */
function removedColors(operations: readonly Operation[]): { hex: string; tolerance: number }[] {
  const pairs = operations.flatMap((operation) =>
    operation.op === "remove" ? [{ hex: operation.color, tolerance: operation.tolerance }] : [],
  )
  return [...new Map(pairs.map((pair) => [`${pair.hex} ${pair.tolerance}`, pair])).values()]
}

/**
 * What is taken of a written file's pixels: their alpha, and what is left of each color a removal named. What is
 * left out of the places of those is counted into `counts`.
 */
export function measuredOf(
  pixels: Rgba,
  operations: readonly Operation[],
  counts: Cut,
): Pick<FileFacts, "alpha" | "key_colors"> {
  const named = removedColors(operations)
  return {
    alpha: measureAlpha(pixels),
    ...(named.length === 0 ? {} : { key_colors: keyColorsOf(pixels, named, DEFAULT_LIMIT, counts, FILE_KEY_PLACES) }),
  }
}
