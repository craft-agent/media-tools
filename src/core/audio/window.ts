import { ToolError } from "../errors"
import type { TakeSamples } from "../samples/sound"

/** The samples that are measured, as places counted from the sound's first sample: from `start` on, and before `end` where one is given. */
export type Window = { start: number; end?: number }

/** The nearest whole number to a number, a tie going to the later. */
export function nearest(x: number): number {
  const before = Math.floor(x)
  // What lies past the whole number before is a number of its own, exactly. Adding a half first and flooring would
  // bring the largest number under a half up to the next whole number.
  return x - before >= 0.5 ? before + 1 : before
}

/** The nearest sample to a time at a rate, a tie going to the later. */
export function sampleAt(seconds: number, rate: number): number {
  return nearest(seconds * rate)
}

/** The window a call's times ask for at a rate: each time turned into the nearest sample once, a tie going to the later. A window that holds no sample is refused. */
export function windowOf(times: { start?: number; end?: number }, rate: number): Window {
  const start = times.start === undefined ? 0 : sampleAt(times.start, rate)
  if (times.end === undefined) return { start }
  const end = sampleAt(times.end, rate)
  if (end <= start) {
    throw new ToolError(
      "invalid_argument",
      `The window holds no sample: at ${rate.toLocaleString("en-US")} samples a second it starts at sample ${start.toLocaleString("en-US")} and ends before sample ${end.toLocaleString("en-US")}.`,
    )
  }
  return { start, end }
}

/** Hands on the samples of a window alone, as the pieces of the whole sound go by: `seen` counts the frames that went by, `handed` those handed on. */
export function windowed(
  window: Window,
  channels: number,
  take: TakeSamples,
): { take: TakeSamples; seen(): number; handed(): number } {
  let seen = 0
  let handed = 0
  return {
    take(piece) {
      const frames = piece.length / channels
      // The frames of the piece that lie in the window, counted within the piece.
      const from = Math.max(window.start, seen) - seen
      const to = Math.min(window.end ?? Infinity, seen + frames) - seen
      seen += frames
      if (to <= from) return
      handed += to - from
      take(piece.subarray(from * channels, to * channels))
    },
    seen: () => seen,
    handed: () => handed,
  }
}
