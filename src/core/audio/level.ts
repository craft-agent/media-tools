import { ToolError } from "../errors"

/**
 * The arithmetic of a level. A level is a logarithm, and a runtime's own logarithm is an approximation that
 * differs between two runtimes in its last bits, so the ones here are built from `+`, `-`, `*`, `/` and the bits
 * of a number, whose results the language fixes: the same number comes out under every runtime and on every
 * machine. Each series has a fixed number of terms and is added in one order.
 */

/** The bits of one number, to take it apart and to put one together. */
const bits = new DataView(new ArrayBuffer(8))

/** The natural logarithm of 2 in two parts: its upper bits, and what they leave of it. */
const LN2_HIGH = 0.6931471803691238
const LN2_LOW = 1.9082149292705877e-10

/** The natural logarithm of 10, and one over it. */
const LN10 = 2.302585092994046
const ONE_OVER_LN10 = 0.4342944819032518

/** The root of a half: a fraction is brought between it and its double before the series, which is then short. */
const ROOT_OF_HALF = 0.7071067811865476

/** Two to the power 52, by which a number too small to hold its exponent in its bits is brought up first. */
const TWO_TO_52 = 4503599627370496

/** The smallest number that holds its exponent in its bits. */
const SMALLEST_NORMAL = 2.2250738585072014e-308

/** The bits of a number's upper half that hold its fraction, and the upper half of a number from 1 to 2. */
const FRACTION_BITS = 0x000fffff
const FROM_ONE = 0x3ff00000

/** The exponent that the bits of 1 hold, and how many bits an exponent takes. */
const EXPONENT_OF_ONE = 1023
const EXPONENT_MASK = 0x7ff

/** The last odd number of the series of the logarithm: 13 terms, from 1/27 down to 1/3. */
const LAST_LOGARITHM_TERM = 27

/** The terms of the series of the exponential. */
const EXPONENTIAL_TERMS = 20

/** The natural logarithm of a finite number above 0. */
function ln(x: number): number {
  let scaled = x
  let exponent = 0
  if (x < SMALLEST_NORMAL) {
    scaled = x * TWO_TO_52
    exponent = -52
  }
  bits.setFloat64(0, scaled)
  const high = bits.getUint32(0)
  exponent += ((high >>> 20) & EXPONENT_MASK) - EXPONENT_OF_ONE
  // The fraction, from 1 to 2, and then from the root of a half to the root of 2.
  bits.setUint32(0, (high & FRACTION_BITS) | FROM_ONE)
  let fraction = bits.getFloat64(0)
  if (fraction > 2 * ROOT_OF_HALF) {
    fraction = fraction / 2
    exponent += 1
  }
  // ln m = 2 atanh z = 2z (1 + z^2/3 + z^4/5 + ...) with z = (m - 1) / (m + 1), from the smallest term on.
  const z = (fraction - 1) / (fraction + 1)
  const square = z * z
  let sum = 0
  for (let odd = LAST_LOGARITHM_TERM; odd >= 3; odd -= 2) sum = (sum + 1 / odd) * square
  return exponent * LN2_HIGH + (2 * z + 2 * z * sum + exponent * LN2_LOW)
}

/**
 * The base-10 logarithm of a finite number above 0. It gives 0, 1 and 2 for 1, 10 and 100, and is within a few
 * units in the last place of the logarithm itself. Anything else throws.
 */
export function log10(x: number): number {
  if (!(x > 0 && x < Infinity)) {
    throw new ToolError("internal_error", "A logarithm is taken of a finite number above 0.")
  }
  return ln(x) * ONE_OVER_LN10
}

/** e to a power from 0 to the natural logarithm of 10: the power of two taken apart, and a series for the rest. */
function exp(power: number): number {
  const doublings = Math.floor(power / (LN2_HIGH + LN2_LOW) + 0.5)
  const rest = power - doublings * LN2_HIGH - doublings * LN2_LOW
  let sum = 0
  for (let term = EXPONENTIAL_TERMS; term >= 1; term--) sum = (sum + 1) * (rest / term)
  let result = 1 + sum
  for (let done = 0; done < doublings; done++) result = result * 2
  return result
}

/** The powers of ten from 10^0 to 10^22, each of which a number holds exactly. */
const TENS = [
  1, 10, 100, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15, 1e16, 1e17, 1e18, 1e19, 1e20, 1e21,
  1e22,
]

/** The largest power of ten that is taken in one step. */
const LARGEST_STEP = TENS.length - 1

/** The farthest from 0 a power of ten is taken. */
const MAX_POWER = 300

/**
 * Ten to the power of a finite number from -300 to 300. The whole part of the power is taken by powers of ten
 * that are exact and the rest by a series, so a whole power from -22 to 22 gives the nearest number to the power
 * of ten itself: 0.001 for -3. Anything else throws.
 */
export function exp10(x: number): number {
  if (!(x >= -MAX_POWER && x <= MAX_POWER)) {
    throw new ToolError("internal_error", `Ten is raised to a power from -${MAX_POWER} to ${MAX_POWER}.`)
  }
  let whole = Math.floor(x)
  let rest = x - whole
  // Just under a whole power the rest can round to 1: that is the next whole power, with nothing left over.
  if (rest >= 1) {
    whole += 1
    rest = 0
  }
  let result = exp(rest * LN10)
  let left = whole
  while (left > 0) {
    const step = left > LARGEST_STEP ? LARGEST_STEP : left
    result = result * TENS[step]!
    left -= step
  }
  while (left < 0) {
    const step = left < -LARGEST_STEP ? LARGEST_STEP : -left
    result = result / TENS[step]!
    left += step
  }
  return result
}

/**
 * A finite magnitude above 0 as a level in decibels: 20 times its base-10 logarithm, so a magnitude of 1 is 0 dB.
 * Anything else throws.
 */
export function levelOf(magnitude: number): number {
  return 20 * log10(magnitude)
}

/** A finite mean square above 0 as a level in decibels: 10 times its base-10 logarithm. Anything else throws. */
export function levelOfPower(power: number): number {
  return 10 * log10(power)
}

/**
 * The magnitude a level in decibels from -6,000 to 6,000 stands for: ten to the power of a twentieth of it.
 * Anything else throws.
 */
export function magnitudeOf(level: number): number {
  return exp10(level / 20)
}

/** How a number is brought to its decimals: to the nearest, a half going away from zero, or up. */
export type Rounding = "nearest" | "up"

/** The most decimals a number is brought to. */
export const MAX_DECIMALS = 6

/** The powers of ten a number of so many decimals is a whole number over, as whole numbers of any size. */
const WHOLE_TENS = [1n, 10n, 100n, 1000n, 10000n, 100000n, 1000000n]

/** The exponent the bits hold for a number that is a whole number of 53 bits: 1023 and the 52 bits of a fraction. */
const EXPONENT_OF_WHOLE = 1075

/**
 * A finite number to so many decimals, from 0 to 6, taken from its exact value. A number is a whole number times
 * a power of two, so its decimals are taken in whole numbers, and no rounding of a result on the way decides
 * them. `up` is toward the larger number, which a number that is held against a ceiling takes: one that is over
 * the ceiling must not read as the ceiling. The result is read from its decimal digits, so it is the number
 * nearest to them.
 */
export function rounded(value: number, digits: number, rounding: Rounding = "nearest"): number {
  if (!Number.isFinite(value) || !Number.isInteger(digits) || digits < 0 || digits > MAX_DECIMALS) {
    throw new ToolError("internal_error", `A finite number is brought to 0 to ${MAX_DECIMALS} decimals.`)
  }
  if (value === 0) return 0
  bits.setFloat64(0, value)
  const high = bits.getUint32(0)
  const negative = high >>> 31 === 1
  const exponent = (high >>> 20) & EXPONENT_MASK
  const fraction = (BigInt(high & FRACTION_BITS) << 32n) | BigInt(bits.getUint32(4))
  // The number is `whole` times two to the power `power`; the smallest numbers hold no leading bit.
  const whole = exponent === 0 ? fraction : fraction | (1n << 52n)
  const power = (exponent === 0 ? 1 : exponent) - EXPONENT_OF_WHOLE
  const tens = WHOLE_TENS[digits]!
  let numerator = whole * tens
  let denominator = 1n
  if (power >= 0) numerator <<= BigInt(power)
  else denominator <<= BigInt(-power)
  let quotient = numerator / denominator
  const rest = numerator - quotient * denominator
  if (rounding === "up") {
    // Up is away from zero for a number above 0, and toward it for one under.
    if (!negative && rest > 0n) quotient += 1n
  } else if (2n * rest >= denominator) quotient += 1n
  const decimals = digits > 0 ? `.${String(quotient % tens).padStart(digits, "0")}` : ""
  const text = `${quotient / tens}${decimals}`
  return Number(negative && quotient !== 0n ? `-${text}` : text)
}
