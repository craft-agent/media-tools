/** A half turn, as the number the package takes for it. */
export const PI = 3.141592653589793

/** The last power of the series of the sine: 14 terms, from x^27 down to x. */
const LAST_SINE_POWER = 27

/** The last power of the series of the cosine: 14 terms, from x^26 down to 1. */
const LAST_COSINE_POWER = 26

/**
 * The sine of an angle from 0 to a quarter turn: its series about 0 up to the 27th power of the angle, nested from
 * the smallest term on, as `x (1 − x²/(2·3) (1 − x²/(4·5) (… (1 − x²/(26·27)))))`. It is the package's own because
 * a runtime's own differs from another's in its last digit. Near a quarter turn it passes 1 by a last digit.
 */
export function sine(x: number): number {
  const square = x * x
  let rest = 0
  for (let k = LAST_SINE_POWER; k >= 3; k -= 2) rest = (rest + 1) * (-square / (k * (k - 1)))
  return x * (1 + rest)
}

/**
 * The sine of so many half turns, for a number of 0 or more: `sin(π v)`. The number is brought into a quarter turn
 * by steps that are exact (what it leaves over 2, then over 1, then its distance from a half turn), and the series
 * takes the rest.
 */
export function sineOfHalfTurns(v: number): number {
  let t = v - 2 * Math.floor(v / 2)
  let sign = 1
  if (t >= 1) {
    sign = -1
    t = t - 1
  }
  if (t > 0.5) t = 1 - t
  return sign * sine(PI * t)
}

/**
 * The cosine of an angle from 0 to a quarter turn: its series about 0 up to the 26th power of the angle, nested
 * from the smallest term on.
 */
export function cosine(x: number): number {
  const square = x * x
  let rest = 0
  for (let k = LAST_COSINE_POWER; k >= 2; k -= 2) rest = (rest + 1) * (-square / (k * (k - 1)))
  return 1 + rest
}
