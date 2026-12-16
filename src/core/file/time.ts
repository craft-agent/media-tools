/** The parts of a second a time is kept to: a microsecond. */
const PARTS = 1_000_000n

/** The digits a microsecond takes after the point. */
const PART_DIGITS = 6

/**
 * A fraction of a second, as two whole numbers: a count of ticks over the ticks a second holds. Times are added
 * and compared as fractions, and become a number once, at the end.
 */
export type Fraction = { ticks: bigint; perSecond: bigint }

/** The fraction that is `ticks` over `perSecond`. A second that holds no ticks, or fewer than none, gives none. */
export function fraction(ticks: number | bigint, perSecond: number | bigint): Fraction | undefined {
  const one = { ticks: BigInt(ticks), perSecond: BigInt(perSecond) }
  return one.perSecond > 0n ? one : undefined
}

function greatestDivisor(a: bigint, b: bigint): bigint {
  let [x, y] = [a < 0n ? -a : a, b]
  while (y !== 0n) [x, y] = [y, x % y]
  return x === 0n ? 1n : x
}

/** The sum of two fractions, in lowest terms. */
export function add(a: Fraction, b: Fraction): Fraction {
  const ticks = a.ticks * b.perSecond + b.ticks * a.perSecond
  const perSecond = a.perSecond * b.perSecond
  const divisor = greatestDivisor(ticks, perSecond)
  return { ticks: ticks / divisor, perSecond: perSecond / divisor }
}

/** Whether `a` is less than `b`. */
export function less(a: Fraction, b: Fraction): boolean {
  return a.ticks * b.perSecond < b.ticks * a.perSecond
}

/**
 * The fraction in seconds, to the microsecond: rounded to the nearest, a half away from zero. The rounding is done
 * on whole numbers and the result is read from its decimal digits, so the same fraction gives the same number
 * wherever it is computed. A time past what a number holds is not finite: no header of a file gives one.
 */
export function seconds(time: Fraction): number {
  const scaled = time.ticks * PARTS
  const magnitude = scaled < 0n ? -scaled : scaled
  const rounded = (magnitude * 2n + time.perSecond) / (time.perSecond * 2n)
  const digits = `${rounded / PARTS}.${String(rounded % PARTS).padStart(PART_DIGITS, "0")}`
  return Number(scaled < 0n && rounded !== 0n ? `-${digits}` : digits)
}
