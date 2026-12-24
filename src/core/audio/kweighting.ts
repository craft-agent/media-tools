/**
 * The K-weighting of ITU-R BS.1770-5: a high shelf and then a high-pass, both of the second order. The
 * Recommendation prints the two filters for 48,000 samples a second alone and asks, at another rate, for
 * coefficients that give the same response. They are taken here from the analog prototype that the meters in wide
 * use take, brought to the rate by the bilinear transform. The transform keeps the two frequencies and the gain of
 * the prototype, and at 48,000 it gives the printed coefficients to their last printed digit; there the printed ones
 * are used as they are. Between those frequencies the curve bends with the rate, more at a low one: at 2,000 Hz the
 * two filters together give +3.07 dB at 48,000 samples a second, +3.08 at 44,100, +3.05 at 96,000 and +3.49 at
 * 8,000.
 */

/** One filter of the second order: b0, b1 and b2, then a1 and a2, with an a0 of 1. */
export type Biquad = readonly [b0: number, b1: number, b2: number, a1: number, a2: number]

/** The two filters of the K-weighting at one sampling rate: the shelf, then the high-pass. */
export type KWeighting = { shelf: Biquad; highPass: Biquad }

/** The fewest samples a second of a stream the K-weighting is given for: the first whole number above twice the frequency its shelf turns at. */
export const LEAST_K_WEIGHTED_RATE = 3364

/** Half a turn, in radians. */
const PI = 3.141592653589793

/** The frequency at which the shelf of the analog prototype turns, in Hz. */
const SHELF_HZ = 1681.974450955533

/** The gain of the shelf, 3.999843853973347 dB, as a factor. */
const SHELF_HIGH = 1.5848647011308556

/** The gain of the shelf's middle term: its factor to the power 0.4996667741545416. */
const SHELF_BAND = 1.2587209302325617

/** The Q of the shelf. */
const SHELF_Q = 0.7071752369554196

/** The frequency at which the high-pass of the analog prototype turns, in Hz. */
const PASS_HZ = 38.13547087602444

/** The Q of the high-pass. */
const PASS_Q = 0.5003270373238773

/** The samples a second the Recommendation prints the two filters for. */
export const PRINTED_RATE = 48000

/** ITU-R BS.1770-5, Annex 1, Table 1: the shelf at 48,000 samples a second, as printed. */
const PRINTED_SHELF: Biquad = [
  1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585,
]

/** ITU-R BS.1770-5, Annex 1, Table 2: the high-pass at 48,000 samples a second, as printed. */
const PRINTED_PASS: Biquad = [1, -2, 1, -1.99004745483398, 0.99007225036621]

/** The last power of the series of the sine: 14 terms, from x^27 down to x. */
const LAST_SINE_POWER = 27

/** The last power of the series of the cosine: 14 terms, from x^26 down to 1. */
const LAST_COSINE_POWER = 26

/**
 * The tangent of an angle from 0 to a quarter turn. It is the package's own because a runtime's own differs from
 * another's in its last digit.
 */
export function tangent(x: number): number {
  const square = x * x
  // The series of the sine and of the cosine, each added from the smallest term on.
  let sine = 0
  for (let k = LAST_SINE_POWER; k >= 3; k -= 2) sine = (sine + 1) * (-square / (k * (k - 1)))
  let cosine = 0
  for (let k = LAST_COSINE_POWER; k >= 2; k -= 2) cosine = (cosine + 1) * (-square / (k * (k - 1)))
  return (x * (1 + sine)) / (1 + cosine)
}

/** The two filters as the bilinear transform brings the analog prototype to a rate. */
export function transformedAt(rate: number): KWeighting {
  let k = tangent((PI * SHELF_HZ) / rate)
  let a0 = 1 + k / SHELF_Q + k * k
  const shelf: Biquad = [
    (SHELF_HIGH + (SHELF_BAND * k) / SHELF_Q + k * k) / a0,
    (2 * (k * k - SHELF_HIGH)) / a0,
    (SHELF_HIGH - (SHELF_BAND * k) / SHELF_Q + k * k) / a0,
    (2 * (k * k - 1)) / a0,
    (1 - k / SHELF_Q + k * k) / a0,
  ]
  k = tangent((PI * PASS_HZ) / rate)
  a0 = 1 + k / PASS_Q + k * k
  return { shelf, highPass: [1, -2, 1, (2 * (k * k - 1)) / a0, (1 - k / PASS_Q + k * k) / a0] }
}

/**
 * The two filters of the K-weighting at a rate, or none where the rate is under the least one: there half the rate
 * is under the frequency the shelf turns at, and the transform has nothing to give.
 */
export function kWeightingAt(rate: number): KWeighting | undefined {
  if (rate === PRINTED_RATE) return { shelf: PRINTED_SHELF, highPass: PRINTED_PASS }
  if (rate < LEAST_K_WEIGHTED_RATE) return undefined
  return transformedAt(rate)
}
