import { describe, expect, test } from "bun:test"
import { collector } from "../samples/samples.testing"
import { sampleAt, windowOf, windowed, type Window } from "./window"

describe("the window a call's times ask for", () => {
  test("is the whole sound with no times", () => {
    expect(windowOf({}, 8000)).toEqual({ start: 0 })
  })

  test("takes each time to the nearest sample, half a sample going to the later", () => {
    expect([sampleAt(0.5, 1), sampleAt(1.5, 1), sampleAt(1.49, 1), sampleAt(0, 1)]).toEqual([1, 2, 1, 0])
    // The largest numbers under a half and under one and a half: a half added to either gives the next whole.
    expect(0.49999999999999994 + 0.5).toBe(1)
    expect([sampleAt(0.49999999999999994, 1), sampleAt(1.4999999999999998, 1)]).toEqual([0, 1])
    expect([sampleAt(2.5, 1), sampleAt(7, 48_000), sampleAt(2_000_000_000, 192_000)]).toEqual([3, 336_000, 384e12])
    expect(windowOf({ start: 0.05, end: 0.45 }, 48_000)).toEqual({ start: 2400, end: 21_600 })
    expect(windowOf({ start: 0.0000625, end: 1 }, 8000)).toEqual({ start: 1, end: 8000 })
  })

  test("needs no end, and takes an end of its own", () => {
    expect(windowOf({ start: 2 }, 100)).toEqual({ start: 200 })
    expect(windowOf({ end: 2 }, 100)).toEqual({ start: 0, end: 200 })
  })

  test.each([
    [
      { start: 1, end: 1.00001 },
      8000,
      "at 8,000 samples a second it starts at sample 8,000 and ends before sample 8,000.",
    ],
    [{ end: 0.00001 }, 48_000, "at 48,000 samples a second it starts at sample 0 and ends before sample 0."],
    [{ start: 2, end: 1 }, 1000, "at 1,000 samples a second it starts at sample 2,000 and ends before sample 1,000."],
  ])("is refused where it holds no sample: %p", (times, rate, said) => {
    expect(() => windowOf(times, rate)).toThrow(`The window holds no sample: ${said}`)
    expect(() => windowOf(times, rate)).toThrow(expect.objectContaining({ code: "invalid_argument" }))
  })
})

/** A sound of `frames` frames whose samples say their frame and channel: `10 * frame + channel`. */
function sound(frames: number, channels: number): Float64Array {
  return Float64Array.from({ length: frames * channels }, (_, at) => 10 * Math.floor(at / channels) + (at % channels))
}

/** Every way of cutting `frames` frames into two and three pieces, pieces of no frame among them, as the cuts. */
function cuts(frames: number): number[][] {
  const ways: number[][] = []
  for (let first = 0; first <= frames; first++) {
    ways.push([0, first, frames])
    for (let second = first; second <= frames; second++) ways.push([0, first, second, frames])
  }
  return ways
}

describe("the samples of a window as the pieces go by", () => {
  const FRAMES = 7

  test.each([1, 2])("are exactly the window's frames, of %p channels, however the sound is cut", (channels) => {
    const windows: Window[] = [
      { start: 0, end: 3 },
      { start: 2, end: 5 },
      { start: 4 },
      { start: 4, end: 7 },
      { start: 5, end: 99 },
      { start: 9, end: 11 },
      { start: 9 },
      { start: 0 },
    ]
    const whole = sound(FRAMES, channels)
    for (const window of windows) {
      const expected = [...whole.subarray(window.start * channels, (window.end ?? FRAMES) * channels)]
      for (const way of cuts(FRAMES)) {
        const taken = collector()
        const cut = windowed(window, channels, taken.take)
        for (let piece = 1; piece < way.length; piece++) {
          cut.take(whole.subarray(way[piece - 1]! * channels, way[piece]! * channels))
        }
        expect([window, way, taken.samples()]).toEqual([window, way, expected])
        expect([cut.seen(), cut.handed()]).toEqual([FRAMES, expected.length / channels])
        expect(taken.pieces.filter((piece) => piece.length === 0)).toEqual([])
      }
    }
  })

  test("are a part of the piece itself, with no copy", () => {
    const whole = sound(4, 2)
    let handed: Float64Array | undefined
    windowed({ start: 1, end: 3 }, 2, (piece) => (handed = piece)).take(whole)
    expect(handed!.buffer).toBe(whole.buffer)
    expect([handed!.byteOffset, handed!.length]).toEqual([16, 4])
  })
})
