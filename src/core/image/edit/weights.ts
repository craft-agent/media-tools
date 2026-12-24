import { ToolError } from "../../errors"

/** The rules of scaling, as a call names them. */
export const SCALE_RULES = ["nearest", "box", "triangle", "catmull_rom", "mitchell"] as const

/** One of the rules of scaling. */
export type ScaleRule = (typeof SCALE_RULES)[number]

/** The rules that weigh pixels: every rule but the one that copies the nearest. */
export type WeighingRule = Exclude<ScaleRule, "nearest">

/** The weights of one axis of a scaling, for the pixels of the result that are made. */
export type AxisWeights = {
  /** For each pixel made, the first pixel of the picture that counts toward it. */
  first: Int32Array
  /** For each pixel made, how many pixels of the picture count toward it, from that first one on. */
  count: Int32Array
  /** The weights, `taps` to a pixel made: of the pixel at `first` and of those after it, and 0 past `count`. */
  weights: Int32Array
  /** The most pixels that count toward one pixel made. */
  taps: number
  /** What the weights of one pixel made add up to. */
  one: number
}

/** What the weights of one pixel made by a kernel add up to: they are whole numbers of 65,536ths. */
const KERNEL_ONE = 65_536

/** A kernel that is a polynomial. */
type Kernel = {
  /** How far from a pixel's center the kernel reaches, in its own unit: it is 0 from there on. */
  reach: number
  /** The kernel's value at `a / d`, times a factor that is the same for every `a`. */
  value: (a: bigint, d: bigint) => bigint
}

/** The kernel of each rule that has one. The two cubics are those of Mitchell and Netravali. */
const KERNELS: Readonly<Record<Exclude<WeighingRule, "box">, Kernel>> = {
  triangle: { reach: 1, value: (a, d) => d - a },
  catmull_rom: {
    reach: 2,
    value: (a, d) =>
      a < d
        ? 3n * a ** 3n - 5n * a ** 2n * d + 2n * d ** 3n
        : -(a ** 3n) + 5n * a ** 2n * d - 8n * a * d ** 2n + 4n * d ** 3n,
  },
  mitchell: {
    reach: 2,
    value: (a, d) =>
      a < d
        ? 21n * a ** 3n - 36n * a ** 2n * d + 16n * d ** 3n
        : -7n * a ** 3n + 36n * a ** 2n * d - 60n * a * d ** 2n + 32n * d ** 3n,
  },
}

/**
 * The pixel of the picture a pixel of the result takes by the nearest, along an axis scaled from `from` pixels to
 * `to`.
 */
export function nearestOf(from: number, to: number, pixel: number): number {
  const center = (2 * pixel + 1) * from
  const span = 2 * to
  return (center - (center % span)) / span
}

/** The weights of an axis whose runs of pixels are known, with room for the weights, which are all still 0. */
function roomFor(first: Int32Array, count: Int32Array, one: number): AxisWeights {
  let taps = 0
  for (const each of count) taps = Math.max(taps, each)
  return { first, count, weights: new Int32Array(count.length * taps), taps, one }
}

/** The weights of an axis that keeps its length: each pixel made takes the pixel of its own place. */
function unfiltered(start: number, length: number): AxisWeights {
  const first = Int32Array.from({ length }, (_, made) => start + made)
  const axis = roomFor(first, new Int32Array(length).fill(1), 1)
  axis.weights.fill(1)
  return axis
}

/**
 * The weights of the box: on a line where a pixel of the result covers `from` and a pixel of the picture `to`, the
 * length the two share.
 */
function boxWeights(from: number, to: number, start: number, length: number): AxisWeights {
  const first = new Int32Array(length)
  const count = new Int32Array(length)
  for (let made = 0; made < length; made++) {
    const low = (start + made) * from
    first[made] = Math.floor(low / to)
    count[made] = Math.floor((low + from - 1) / to) - first[made] + 1
  }
  const axis = roomFor(first, count, from)
  for (let made = 0; made < length; made++) {
    const low = (start + made) * from
    for (let tap = 0; tap < count[made]; tap++) {
      const pixel = first[made] + tap
      axis.weights[made * axis.taps + tap] = Math.min(low + from, (pixel + 1) * to) - Math.max(low, pixel * to)
    }
  }
  return axis
}

/**
 * Writes from `at` on the weights of one pixel made, which add up to {@link KERNEL_ONE}: each share over the sum of
 * the shares floored to a whole number, and what is then missing one each to the weights the floor took most from,
 * the first of two it took as much from.
 */
function apportion(shares: readonly bigint[], weights: Int32Array, at: number): void {
  let sum = 0n
  for (const share of shares) sum += share
  if (sum <= 0n) throw new ToolError("internal_error", "The weights of a pixel do not add up to more than nothing.")
  let missing = KERNEL_ONE
  /** What the floor took from each weight, in parts of the sum. */
  const taken = shares.map((share, tap) => {
    const parts = share * BigInt(KERNEL_ONE)
    let weight = parts / sum
    // A bigint division cuts toward zero, which for a share under nothing is above the floor.
    if (weight * sum > parts) weight -= 1n
    weights[at + tap] = Number(weight)
    missing -= Number(weight)
    return parts - weight * sum
  })
  if (missing === 0) return
  const order = taken.map((_, tap) => tap)
  order.sort((a, b) => (taken[a] === taken[b] ? a - b : taken[a] < taken[b] ? 1 : -1))
  for (let next = 0; next < missing; next++) weights[at + order[next]]++
}

/**
 * The weights of a kernel. Distances are counted on a line where the center of pixel `j` of the picture lies at
 * `(2j + 1) * to` and that of pixel `i` of the result at `(2i + 1) * from`, and the kernel's unit is `unit`.
 */
function kernelWeights({ reach, value }: Kernel, from: number, to: number, start: number, length: number): AxisWeights {
  const unit = 2 * Math.max(from, to)
  const within = reach * unit
  const first = new Int32Array(length)
  const count = new Int32Array(length)
  for (let made = 0; made < length; made++) {
    const center = (2 * (start + made) + 1) * from
    /** How far the center of the picture's first pixel is before where the reach begins. */
    const short = center - within - to
    first[made] = short < 0 ? 0 : Math.floor(short / (2 * to)) + 1
    const last = Math.min(from - 1, Math.floor((center + within - to - 1) / (2 * to)))
    count[made] = last - first[made] + 1
  }
  const axis = roomFor(first, count, KERNEL_ONE)
  const scale = BigInt(unit)
  for (let made = 0; made < length; made++) {
    const center = (2 * (start + made) + 1) * from
    const shares = Array.from({ length: count[made] }, (_, tap) => {
      const distance = Math.abs((2 * (first[made] + tap) + 1) * to - center)
      return value(BigInt(distance), scale)
    })
    apportion(shares, axis.weights, made * axis.taps)
  }
  return axis
}

/**
 * The weights along an axis scaled from `from` pixels to `to`, for the `length` pixels of the result from `start`
 * on: the whole of it where neither is given.
 */
export function weightsOf(rule: WeighingRule, from: number, to: number, start = 0, length = to - start): AxisWeights {
  if (from === to) return unfiltered(start, length)
  if (rule === "box") return boxWeights(from, to, start, length)
  return kernelWeights(KERNELS[rule], from, to, start, length)
}
