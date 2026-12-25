import { ToolError } from "../../errors"
import { PI, sine } from "../sine"

/** The curves a fade can run along. */
export const CURVES = ["linear", "quarter_sine", "half_cosine"] as const

/** One of {@link CURVES}. */
export type Curve = (typeof CURVES)[number]

/** Fails on a curve that is none of {@link CURVES}: a tool's mistake, not a call's. */
function requireCurve(curve: Curve): void {
  if (!CURVES.includes(curve)) {
    throw new ToolError("internal_error", "A fade runs along one of the curves the conventions list.")
  }
}

/**
 * The curve at `t`, from 0 to 1: `linear` is `t`, `quarter_sine` is `sin(π t / 2)` and `half_cosine` is its square.
 * Each curve that is no straight line is taken from its lower half, since the difference `1 − cos(π t)` loses its
 * digits near 0 and the sine's series passes 1 near a quarter turn.
 */
export function curveAt(curve: Curve, t: number): number {
  requireCurve(curve)
  if (curve === "linear") return t
  if (t <= 0.5) {
    const s = sine((PI * t) / 2)
    return curve === "quarter_sine" ? s : s * s
  }
  const s = sine((PI * (1 - t)) / 2)
  const rest = 1 - s * s
  return curve === "quarter_sine" ? Math.sqrt(rest) : rest
}

/** What a fade in of `n` samples multiplies its sample `i` by, counted from 0: the curve at the sample's center. */
export function fadeIn(curve: Curve, i: number, n: number): number {
  return curveAt(curve, (i + 0.5) / n)
}
