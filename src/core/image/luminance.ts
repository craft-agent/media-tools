import { cutDecimalOf } from "../decimal"
import { CHANNEL_MAX, channelsOf, type Rgb } from "./hex"

/**
 * The contrast ratio WCAG 2 defines between two colors, in whole numbers: "Contrast is the ratio WCAG 2 defines
 * between two colors" in `docs/conventions.md`. A runtime's own power is an approximation that differs between
 * runtimes, so a ratio is bounded here from below and from above until both bounds are cut to one number, which is
 * then what the exact ratio is cut to.
 */

/**
 * The decimals a ratio is cut to. It is cut and never rounded up, since it is held against a least value: a ratio
 * of 4.4996 does not reach 4.5, and must not read as it.
 */
const RATIO_DIGITS = 3

/**
 * The decimals a linear value is bounded to, in turn. A ratio is taken at the first of them at which the least
 * and the most it can be are cut to one number.
 */
const LINEAR_DIGITS = [18, 40, 80] as const

/**
 * A value that lies between two whole numbers of parts, both among them. The two are one where the value is a
 * whole number of parts, with nothing cut off.
 */
export type Bounds = { low: bigint; high: bigint }

/** A whole number raised to a whole power, by multiplying. */
function raised(base: bigint, exponent: number): bigint {
  let product = 1n
  for (let times = 0; times < exponent; times++) product *= base
  return product
}

/** The largest channel that is made linear by a division alone. */
const LAST_DIVIDED = 10

/**
 * That division, `c / 255 / 12.92`, in lowest terms: `5 c` over 16,473. A linear value is counted in parts of
 * which 16,473 times a power of ten make one, so that each of these values is a whole number of them.
 */
const DIVIDED = { times: 5n, by: 16_473n } as const

/**
 * What a channel past that is raised to a power, `(c / 255 + 0.055) / 1.055`, as a fraction of whole numbers:
 * `1000 c + 55 * 255` over `1055 * 255`.
 */
const RAISED = { times: 1000n, plus: 55n * BigInt(CHANNEL_MAX), over: 1055n * BigInt(CHANNEL_MAX) } as const

/** The power 2.4 as a fraction: a twelfth power, of which the fifth root is taken. */
const POWER = 12

/** The root that is taken of that power. */
const ROOT = 5

/** The parts that make one where a linear value is bounded to a number of decimals. */
export function oneAt(digits: number): bigint {
  return DIVIDED.by * raised(10n, digits)
}

/**
 * The fifth root of a whole number, cut to a whole number: Newton's iteration from above, which goes down until it
 * stands at the largest number whose fifth power is no more than the one given.
 */
function fifthRoot(of: bigint): bigint {
  if (of < 2n) return of
  let root = 1n << BigInt(Math.ceil(of.toString(2).length / ROOT))
  for (;;) {
    const next = ((BigInt(ROOT) - 1n) * root + of / raised(root, ROOT - 1)) / BigInt(ROOT)
    if (next >= root) return root
    root = next
  }
}

/**
 * The bounds of the linear value of a channel of 8 bits, in the parts of which `one` make one. A channel that is
 * divided is a whole number of them. One that is raised to the power is cut off twice, by a division and by the
 * root, and lies between what is left and one part more, unless neither cut anything off.
 */
function boundsOf(channel: number, one: bigint): Bounds {
  if (channel <= LAST_DIVIDED) {
    const parts = (BigInt(channel) * DIVIDED.times * one) / DIVIDED.by
    return { low: parts, high: parts }
  }
  const powered = raised(RAISED.times * BigInt(channel) + RAISED.plus, POWER) * raised(one, ROOT)
  const over = raised(RAISED.over, POWER)
  const whole = powered / over
  const low = fifthRoot(whole)
  const exact = whole * over === powered && raised(low, ROOT) === whole
  return { low, high: exact ? low : low + 1n }
}

/** The bounds of every channel's linear value at each number of decimals that was asked for. */
const tables = new Map<number, readonly Bounds[]>()

/** The bounds of the linear value of a channel of 8 bits, to a number of decimals, in parts of {@link oneAt}. */
export function linearOf(channel: number, digits: number): Bounds {
  let table = tables.get(digits)
  if (table === undefined) {
    const one = oneAt(digits)
    table = Array.from({ length: CHANNEL_MAX + 1 }, (_, each) => boundsOf(each, one))
    tables.set(digits, table)
  }
  return table[channel]!
}

/** The parts of a luminance that red, green and blue are, in ten-thousandths: 0.2126, 0.7152 and 0.0722. */
const WEIGHTS = [2126n, 7152n, 722n] as const

/** What those parts add up to, and so the parts of a luminance that one part of a linear value is. */
export const WEIGHTS_ADD_UP_TO = 10_000n

/** What a luminance is raised by on either side of a ratio, as a fraction: 0.05 is 1 over 20. */
const RAISED_BY_ONE_OVER = 20n

/**
 * The bounds of the relative luminance of a color, to a number of decimals, in parts of which
 * {@link WEIGHTS_ADD_UP_TO} times {@link oneAt} make one, the luminance of white.
 */
export function luminanceOf(rgb: Rgb, digits: number): Bounds {
  const [red, green, blue] = channelsOf(rgb).map((channel) => linearOf(channel, digits))
  return {
    low: WEIGHTS[0] * red!.low + WEIGHTS[1] * green!.low + WEIGHTS[2] * blue!.low,
    high: WEIGHTS[0] * red!.high + WEIGHTS[1] * green!.high + WEIGHTS[2] * blue!.high,
  }
}

/**
 * The ratio of two colors at a number of decimals, cut to its digits from the least it can be and from the most.
 * Where the bounds of the two luminances do not tell which is the lighter, the ratio may be as little as 1.
 */
function ratiosAt(one: Rgb, other: Rgb, digits: number): [least: number, most: number] {
  const [first, second] = [luminanceOf(one, digits), luminanceOf(other, digits)]
  const raisedBy = (oneAt(digits) * WEIGHTS_ADD_UP_TO) / RAISED_BY_ONE_OVER
  const ratio = (lighter: bigint, darker: bigint) => cutDecimalOf(lighter + raisedBy, darker + raisedBy, RATIO_DIGITS)
  const highest = first.high > second.high ? first.high : second.high
  const lowest = first.low < second.low ? first.low : second.low
  const most = ratio(highest, lowest)
  if (first.low >= second.high) return [ratio(first.low, second.high), most]
  if (second.low >= first.high) return [ratio(second.low, first.high), most]
  return [1, most]
}

/**
 * The contrast ratio of two colors, from 1 for two of one luminance to 21 for black and white, cut to three
 * decimals: those of the exact ratio, which is bounded from below and from above with more decimals in turn until
 * both bounds are cut to one number. It is the same whichever of the two colors is given first.
 *
 * Should the bounds at the last of `digits` still be cut to two numbers, the lower is given: no pair of colors is
 * known to come to that.
 */
export function contrastOf(one: Rgb, other: Rgb, digits: readonly number[] = LINEAR_DIGITS): number {
  let least = 1
  for (const each of digits) {
    const [low, high] = ratiosAt(one, other, each)
    if (low === high) return low
    least = low
  }
  return least
}
