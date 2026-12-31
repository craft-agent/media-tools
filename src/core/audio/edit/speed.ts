import { ToolError } from "../../errors"
import { refuseLongWritten } from "../../samples/limits"
import { nearest } from "../window"
import { curveAt } from "./curves"
import { framesOf, roomFor, type Pause, type Sound } from "./sound"

/** How the speed of a sound is changed, as a result names it. */
export const SPEED_METHOD = "wsola"

/** The slowest and the fastest a sound is made to go. */
export const MIN_SPEED = 0.5
export const MAX_SPEED = 2

/** The hop of the result, in seconds: half of a frame of 50 milliseconds. */
const HOP_SECONDS = 0.025

/** How often in a second the first pass of the search looks at the sound. */
const COARSE_RATE = 6000

/** The places of the first pass that the second looks around. */
const KEPT_PLACES = 8

/** The hops between two of which a call is waited for. */
const PIECE_HOPS = 32

/** What the search for a place goes over, and the room it works in, made once for all the frames. */
type Search = {
  /** The sum of the channels of each frame of the sound. */
  line: Float64Array
  /** The sum of each `block` samples of the line: the line itself where a sum is of one sample. */
  blocks: Float64Array
  block: number
  hop: number
  /** The sum of each shift of the first pass. */
  coarse: Float64Array
  /** The sums of the places the first pass keeps, the best first. */
  keptSums: Float64Array
  /** The offsets of those places. */
  keptOffsets: Float64Array
}

/** The sum of the channels of each frame. A sound of one channel is its own, with no copy. */
function lineOf(sound: Sound): Float64Array {
  const { samples, channels } = sound
  if (channels === 1) return samples
  const line = roomFor(framesOf(sound))
  for (let frame = 0; frame < line.length; frame++) {
    let total = 0
    for (let c = 0; c < channels; c++) total += samples[frame * channels + c]!
    line[frame] = total
  }
  return line
}

/**
 * The sum of each `block` samples of the line, one after another; the last holds those there are. A sum of one sample
 * is the sample, so the line stands for its own sums, with no copy.
 */
function blocksOf(line: Float64Array, block: number): Float64Array {
  if (block === 1) return line
  const blocks = roomFor(Math.ceil(line.length / block))
  for (let i = 0; i < blocks.length; i++) {
    const end = Math.min(line.length, block * i + block)
    let total = 0
    for (let at = block * i; at < end; at++) total += line[at]!
    blocks[i] = total
  }
  return blocks
}

/**
 * The sum of the products of `length` numbers from `first` on with those from `second` on; one that lies outside is
 * 0. The two places are whole numbers that were read as 64-bit ones, and the negative of a place of 0 is a 0 only
 * such a number holds. Taken as 32-bit whole numbers here, they and the bounds of the sum index the same samples,
 * and a runtime that indexes by a 64-bit number several times as slowly does not.
 */
function productSum(values: Float64Array, first: number, second: number, length: number): number {
  const one = first | 0
  const other = second | 0
  const from = Math.max(0, -one, -other) | 0
  const to = Math.min(length, values.length - one, values.length - other) | 0
  let sum = 0
  for (let i = from; i < to; i++) sum += values[one + i]! * values[other + i]!
  return sum
}

/**
 * Whether a place stands before another: the larger sum, of equals the offset nearer 0, of two as near the one under
 * 0.
 */
function precedes(sum: number, offset: number, otherSum: number, otherOffset: number): boolean {
  if (sum !== otherSum) return sum > otherSum
  const far = Math.abs(offset)
  const otherFar = Math.abs(otherOffset)
  return far === otherFar ? offset < otherOffset : far < otherFar
}

/**
 * The first pass, on the blocks: of the shifts whose sum is no smaller than that of the shift before and of the shift
 * after, keeps the best, and gives how many it kept.
 */
function keepPeaks(search: Search, place: number, nominal: number): number {
  const { blocks, block, hop, coarse, keptSums, keptOffsets } = search
  const first = Math.ceil(place / block)
  const length = Math.floor((place + 2 * hop) / block) - first
  const lowest = Math.ceil((nominal - 2 * hop - place) / block)
  const shifts = Math.floor((nominal - place) / block) - lowest + 1
  for (let s = 0; s < shifts; s++) coarse[s] = productSum(blocks, first, first + lowest + s, length)
  let kept = 0
  for (let s = 0; s < shifts; s++) {
    const sum = coarse[s]!
    if ((s > 0 && coarse[s - 1]! > sum) || (s < shifts - 1 && coarse[s + 1]! > sum)) continue
    const offset = place + block * (lowest + s) - (nominal - hop)
    let at = kept
    while (at > 0 && precedes(sum, offset, keptSums[at - 1]!, keptOffsets[at - 1]!)) at--
    if (at === KEPT_PLACES) continue
    kept = Math.min(kept + 1, KEPT_PLACES)
    for (let i = kept - 1; i > at; i--) {
      keptSums[i] = keptSums[i - 1]!
      keptOffsets[i] = keptOffsets[i - 1]!
    }
    keptSums[at] = sum
    keptOffsets[at] = offset
  }
  return kept
}

/**
 * The offset from its nominal place of the frame that follows the frame at `place`: the one under which the sound is
 * most like what follows that frame, looked for at every sample around the places the first pass kept, and at the
 * place at which the sound goes on as it is, where that lies within a hop of the nominal one. That place is often the
 * one that fits best, and the sums of the first pass can lose it: a hiss comes to little in them.
 */
function offsetOf(search: Search, place: number, nominal: number): number {
  const { line, block, hop } = search
  const offsets = search.keptOffsets.subarray(0, keepPeaks(search, place, nominal)).sort()
  let next = -hop
  let bestSum = -Infinity
  let best = 0
  const take = (d: number) => {
    const sum = productSum(line, place, nominal + d - hop, 2 * hop)
    if (precedes(sum, d, bestSum, best)) {
      bestSum = sum
      best = d
    }
  }
  for (const offset of offsets) {
    const last = Math.min(hop, offset + block - 1)
    for (let d = Math.max(next, offset - block + 1); d <= last; d++) take(d)
    next = last + 1
  }
  const onward = place + hop - nominal
  if (onward >= -hop && onward <= hop) take(onward)
  return best
}

/** The place in the sound of each frame of the result, found one from the one before it, the first at 0. */
async function placesOf(search: Search, hops: number, factor: number, pause: Pause | undefined): Promise<Float64Array> {
  const { hop } = search
  const places = roomFor(hops + 1)
  for (let m = 0; m < hops; m++) {
    if (m > 0 && m % PIECE_HOPS === 0) await pause?.()
    const nominal = nearest((m + 1) * hop * factor)
    places[m + 1] = nominal + offsetOf(search, places[m]!, nominal)
  }
  return places
}

/** The new samples: across each hop, the frame before goes over into the next along a half cosine. */
async function overlapAdded(
  sound: Sound,
  places: Float64Array,
  hop: number,
  count: number,
  pause: Pause | undefined,
): Promise<Float64Array> {
  const { samples, channels } = sound
  const frames = framesOf(sound)
  const weights = Float64Array.from({ length: hop }, (_, t) => curveAt("half_cosine", t / hop))
  const made = roomFor(count * channels)
  const piece = PIECE_HOPS * hop
  for (let start = 0; start < count; start += piece) {
    if (start > 0) await pause?.()
    const end = Math.min(start + piece, count)
    for (let j = start; j < end; j++) {
      const m = Math.floor(j / hop)
      const t = j - m * hop
      const before = places[m]! + t
      const after = places[m + 1]! + t - hop
      const weight = weights[t]!
      for (let c = 0; c < channels; c++) {
        const a = before >= 0 && before < frames ? samples[before * channels + c]! : 0
        const b = after >= 0 && after < frames ? samples[after * channels + c]! : 0
        made[j * channels + c] = a + weight * (b - a)
      }
    }
  }
  return made
}

/**
 * The sound at another speed and the same pitch, by waveform similarity overlap-add: its frames are divided by the
 * factor, a tie going to the later, and are one at least, and its rate and its channels stay. The result is made of
 * frames of two hops of the sound, one hop apart, each going over into the next along a half cosine. A frame is taken
 * from within a hop of its nominal place, where the sound is most like what follows the frame before it, which is
 * found on the sum of the channels, so that every channel moves alike. A sound too long to write is refused before
 * anything is made. A factor of 1 gives the sound back as it is. `pause` is waited for between the pieces of the
 * search and of the new samples, so that a call's time and its cancellation arrive.
 */
export async function sped(sound: Sound, factor: number, pause?: Pause): Promise<Sound> {
  if (!(factor >= MIN_SPEED && factor <= MAX_SPEED)) {
    throw new ToolError("internal_error", `A change of speed is by a factor from ${MIN_SPEED} to ${MAX_SPEED}.`)
  }
  if (factor === 1) return sound
  const { rate, channels } = sound
  const hop = Math.max(1, nearest(HOP_SECONDS * rate))
  const block = Math.max(1, nearest(rate / COARSE_RATE))
  const count = Math.max(1, nearest(framesOf(sound) / factor))
  refuseLongWritten(count * channels)
  const line = lineOf(sound)
  const search: Search = {
    line,
    blocks: blocksOf(line, block),
    block,
    hop,
    coarse: new Float64Array(Math.floor((2 * hop) / block) + 1),
    keptSums: new Float64Array(KEPT_PLACES),
    keptOffsets: new Float64Array(KEPT_PLACES),
  }
  const places = await placesOf(search, Math.ceil(count / hop), factor, pause)
  return { ...sound, samples: await overlapAdded(sound, places, hop, count, pause) }
}
