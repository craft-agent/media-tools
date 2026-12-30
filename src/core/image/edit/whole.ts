/**
 * A fraction of two whole numbers rounded to the nearest whole number, a half away from zero. The numerator is not
 * under 0 and the denominator is above it. The division is exact while twice the numerator plus the denominator is
 * under 2^53, which every sum an operation on pixels takes is: a whole number that far under 2^53 does not round
 * across another.
 */
export function roundedOf(numerator: number, denominator: number): number {
  return Math.floor((2 * numerator + denominator) / (2 * denominator))
}
