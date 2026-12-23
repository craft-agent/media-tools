import { ToolError } from "./errors"

/** The most decimals a fraction is kept to. */
const MAX_DIGITS = 15

/**
 * A fraction of two whole numbers as a number kept to `digits` decimals, rounded to the nearest with a half away
 * from zero. The rounding is done on whole numbers and the result is read from its decimal digits, so the same
 * fraction gives the same number wherever it is computed.
 */
export function decimalOf(numerator: bigint, denominator: bigint, digits: number): number {
  if (denominator <= 0n || !Number.isInteger(digits) || digits < 0 || digits > MAX_DIGITS) {
    throw new ToolError(
      "internal_error",
      `A fraction is kept to 0 to ${MAX_DIGITS} decimals over a denominator above 0, and not to ${digits} over ${denominator}.`,
    )
  }
  let parts = 1n
  for (let digit = 0; digit < digits; digit++) parts *= 10n
  const scaled = numerator * parts
  const magnitude = scaled < 0n ? -scaled : scaled
  const rounded = (magnitude * 2n + denominator) / (denominator * 2n)
  const whole = `${rounded / parts}`
  const text = digits === 0 ? whole : `${whole}.${String(rounded % parts).padStart(digits, "0")}`
  return Number(scaled < 0n && rounded !== 0n ? `-${text}` : text)
}
