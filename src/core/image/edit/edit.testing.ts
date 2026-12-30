import { readFileSync } from "node:fs"
import type { Orientation, Size } from "../../file/picture/types"
import { sourceOfBytes } from "../../file/source"
import { readPngPixels } from "../../pixels/png"
import type { Rgba } from "../../pixels/rgba"
import type { Box } from "../box"
import type { FitMapping, FitMode, Place } from "./fit"
import { EditRefusal } from "./refusal"
import type { RemovalCounts, RemovalWay } from "./remove"
import type { ScaleRule, WeighingRule } from "./weights"

/** A case that gives pixels: the name they are kept under, and their size. */
type Kept = Size & { expected: string }

/** The cases of `fixtures/cases.json` by their kind, which the README there describes. */
export type Cases = {
  sources: Record<string, Size>
  weights: {
    rule: WeighingRule
    from: number
    to: number
    pixel: number
    first: number
    weights: number[]
    one: number
  }[]
  nearest: { from: number; to: number; pixels: number[] }[]
  scale: (Kept & { source: string; rule: ScaleRule; to: Size; window?: Box })[]
  mapping: ({ picture: Size; canvas: Size; mode: FitMode; place: Place } & (
    { refused: true } | ({ refused?: undefined } & FitMapping)
  ))[]
  fit: (Kept & { source: string; canvas: Size; place: Place; mapping: FitMapping } & (
      | { mode: "contain"; fill: string; rule: ScaleRule }
      | { mode: "cover"; rule: ScaleRule }
      | { mode: "pad"; fill: string }
    ))[]
  turn: (Kept & Orientation & { source: string })[]
  crop: (Kept & { source: string; box: Box })[]
  trim: (Kept & { source: string; at_least: number; box: Box })[]
  flatten: (Kept & { source: string; color: string })[]
  remove: (Kept & {
    source: string
    after?: string
    color: string
    tolerance: number
    by: RemovalWay
  } & RemovalCounts)[]
}

/** The bytes of a file whose path is given from this directory. */
const bytesAt = (path: string) => new Uint8Array(readFileSync(new URL(path, import.meta.url)))

/** The cases the operations are held to. */
export const CASES: Cases = JSON.parse(readFileSync(new URL("./fixtures/cases.json", import.meta.url), "utf8"))

/** The picture of `fixtures/` that a case names as its source. */
export async function sourcePicture(name: string): Promise<Rgba> {
  const { width, height, data } = await readPngPixels(sourceOfBytes(bytesAt(`./fixtures/${name}.png`)))
  return { width, height, data }
}

/** The picture an operation must give of a case. */
export function expectedPicture({ expected, width, height }: Kept): Rgba {
  return { width, height, data: bytesAt(`./fixtures/expected/${expected}.rgba`) }
}

/** The refusal a step throws. */
export function refusalFrom(step: () => unknown): EditRefusal {
  try {
    step()
  } catch (error) {
    if (error instanceof EditRefusal) return error
    throw error
  }
  throw new Error("Nothing was refused.")
}
