import { add, fraction, less, seconds, type Fraction } from "../time"
import type { Animation } from "./types"

/**
 * The delays of an animation's frames as a walk meets them, kept as what they come to and never one by one: a
 * file can hold more frames than memory holds delays.
 */
export type Delays = {
  /**
   * Counts a frame of this delay: `ticks` of the `perSecond` a second holds. A frame that gives no delay is
   * counted with none.
   */
  count(ticks: number | undefined, perSecond: number): void
  /** How many frames were counted. */
  readonly frames: number
  /**
   * What the delays come to: their sum, the shortest and the longest, each to the microsecond. Where a frame gives
   * no delay there is no sum, and the reason says how many give none: nothing stands for a delay a file does not
   * give. `loops` is the count the file gives, where it gives one.
   */
  animation(loops?: number): Animation
}

/**
 * A count of no frames yet. The delays are summed by the parts of a second each counts in, so the sum stays a
 * fraction to the end and is rounded once: no frame's rounding adds up.
 */
export function delays(): Delays {
  const sums = new Map<number, bigint>()
  let shortest: Fraction | undefined
  let longest: Fraction | undefined
  let frames = 0
  let silent = 0
  return {
    get frames() {
      return frames
    },
    count(ticks, perSecond) {
      frames++
      const delay = ticks === undefined ? undefined : fraction(ticks, perSecond)
      if (delay === undefined) {
        silent++
        return
      }
      sums.set(perSecond, (sums.get(perSecond) ?? 0n) + delay.ticks)
      if (shortest === undefined || less(delay, shortest)) shortest = delay
      if (longest === undefined || less(longest, delay)) longest = delay
    },
    animation(loops) {
      const looped = loops === undefined ? {} : { loop_count: loops }
      if (silent > 0 || shortest === undefined || longest === undefined) {
        const why = `The file gives no delay for ${silent} of its ${frames} frames.`
        return { ...looped, absent: { seconds: why, shortest_frame_seconds: why, longest_frame_seconds: why } }
      }
      let sum = fraction(0, 1)!
      for (const [perSecond, ticks] of sums) sum = add(sum, fraction(ticks, perSecond)!)
      return {
        ...looped,
        seconds: seconds(sum),
        shortest_frame_seconds: seconds(shortest),
        longest_frame_seconds: seconds(longest),
      }
    },
  }
}
