import { ToolError } from "./errors"

/** The most decimals a fraction is kept to. */
const MAX_DIGITS = 15

/**
 * A fraction of two whole numbers as the whole number of its parts at `digits` decimals, as `parts` takes it
 * from the fraction's size, and read as a number from its decimal digits. Everything is done on whole numbers, so
 * the same fraction gives the same number wherever it is computed.
 */
function kept(
  numerator: bigint,
  denominator: bigint,
  digits: number,
  parts: (scaled: bigint, denominator: bigint) => bigint,
): number {
  if (denominator <= 0n || !Number.isInteger(digits) || digits < 0 || digits > MAX_DIGITS) {
    throw new ToolError(
      "internal_error",
      `A fraction is kept to 0 to ${MAX_DIGITS} decimals over a denominator above 0, and not to ${digits} over ${denominator}.`,
    )
  }
  let one = 1n
  for (let digit = 0; digit < digits; digit++) one *= 10n
  const scaled = numerator * one
  const count = parts(scaled < 0n ? -scaled : scaled, denominator)
  const whole = `${count / one}`
  const text = digits === 0 ? whole : `${whole}.${String(count % one).padStart(digits, "0")}`
  return Number(scaled < 0n && count !== 0n ? `-${text}` : text)
}

/**
 * A fraction of two whole numbers as a number kept to `digits` decimals, rounded to the nearest with a half away
 * from zero. The rounding is done on whole numbers and the result is read from its decimal digits, so the same
 * fraction gives the same number wherever it is computed.
 */
export function decimalOf(numerator: bigint, denominator: bigint, digits: number): number {
  return kept(numerator, denominator, digits, (scaled, over) => (scaled * 2n + over) / (over * 2n))
}

/**
 * A fraction of two whole numbers as a number cut to `digits` decimals: what is past them is left off, so the
 * number is never further from zero than the fraction. A number that is held against a least value is cut, since
 * rounded to the nearest it could read as one it does not reach.
 */
export function cutDecimalOf(numerator: bigint, denominator: bigint, digits: number): number {
  return kept(numerator, denominator, digits, (scaled, over) => scaled / over)
}

/**
 * A fraction of two whole numbers brought up to `digits` decimals: to the decimal next above it, or to itself
 * where it ends within them, so the digits are never under the fraction. The number is read from those digits and
 * is the one nearest to them. A number that is held against a ceiling is brought up, since rounded to the nearest,
 * one that is over the ceiling could read as the ceiling.
 */
export function upperDecimalOf(numerator: bigint, denominator: bigint, digits: number): number {
  // Up is toward zero for a fraction under 0, which is where a cut goes, and away from it for one above.
  if (numerator < 0n) return cutDecimalOf(numerator, denominator, digits)
  return kept(numerator, denominator, digits, (scaled, over) => (scaled + over - 1n) / over)
}
