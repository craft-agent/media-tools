import { readFileSync } from "node:fs"
import type { Size } from "../../file/picture/types"
import type { WeighingRule } from "./weights"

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
}

/** The cases the operations are held to. */
export const CASES: Cases = JSON.parse(readFileSync(new URL("./fixtures/cases.json", import.meta.url), "utf8"))
