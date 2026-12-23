import { describe, expect, test } from "bun:test"
import { isToolError } from "../errors"
import { FULL_SCALE_OF_FLOATING, fullScaleOfWhole, measurePlain, type PlainHow } from "./plain"

const MONO: PlainHow = { channels: 1, fullScale: FULL_SCALE_OF_FLOATING, keep: 10 }
const STEREO: PlainHow = { ...MONO, channels: 2 }

/** Measures a sound handed over in these pieces. */
function measure(how: PlainHow, ...pieces: number[][]) {
  const measures = measurePlain(how)
  for (const piece of pieces) measures.take(Float64Array.from(piece))
  return measures.done()
}

describe("the sums of each channel", () => {
  test("gives the peak, the sums, the first and the last sample", () => {
    const { frames, channels } = measure(STEREO, [0.1, -0.5, 0.2, 0.25, 0.3, -1 / 3])
    expect(frames).toBe(3)
    expect(channels).toEqual([
      { peak: 0.3, sum: 0.1 + 0.2 + 0.3, squares: 0.1 * 0.1 + 0.2 * 0.2 + 0.3 * 0.3, first: 0.1, last: 0.3 },
      {
        peak: 0.5,
        sum: -0.5 + 0.25 + -1 / 3,
        squares: 0.5 * 0.5 + 0.25 * 0.25 + (1 / 3) * (1 / 3),
        first: -0.5,
        last: -1 / 3,
      },
    ])
  })

  test("takes the first and the last sample past pieces that hold none", () => {
    const { channels } = measure(STEREO, [], [0.1, 0.2], [0.3, 0.4, 0.5, 0.6], [])
    expect(channels.map(({ first, last }) => [first, last])).toEqual([
      [0.1, 0.5],
      [0.2, 0.6],
    ])
  })

  test("gives the same measure to the last bit however the sound is cut", () => {
    // Twelve frames with sums that are not exact, runs at full scale and silences.
    const sound = [
      [0, 0],
      [0.1, -1 / 3],
      [1, 0.7],
      [1, -1],
      [0, 0.0001],
      [0, 0],
      [1 / 3, -1],
      [0.2, -1],
      [0, 0],
      [0.3, 1 / 7],
      [0.0001, 0],
      [0, 0],
    ].flat()
    const how: PlainHow = { ...STEREO, silentUnder: 0.001, leastSilentFrames: 2 }
    const whole = measure(how, sound)
    const frames = sound.length / how.channels
    for (let first = 0; first <= frames; first++) {
      const one = first * how.channels
      expect(measure(how, sound.slice(0, one), sound.slice(one))).toEqual(whole)
      for (let second = first; second <= frames; second++) {
        const two = second * how.channels
        expect(measure(how, sound.slice(0, one), sound.slice(one, two), sound.slice(two))).toEqual(whole)
      }
    }
  })
})

describe("full scale", () => {
  test("is at the two ends of what the whole numbers of a depth hold", () => {
    expect(fullScaleOfWhole(8)).toEqual({ least: -1, most: 127 / 128 })
    expect(fullScaleOfWhole(16)).toEqual({ least: -1, most: 32767 / 32768 })
    expect(fullScaleOfWhole(24)).toEqual({ least: -1, most: 8388607 / 8388608 })
    expect(fullScaleOfWhole(32)).toEqual({ least: -1, most: 2147483647 / 2147483648 })
  })

  test("takes the ends of 16 bits and nothing next to them", () => {
    const { fullScale } = measure({ ...MONO, fullScale: fullScaleOfWhole(16) }, [
      32767 / 32768,
      32766 / 32768,
      -1,
      -32767 / 32768,
    ])
    expect(fullScale).toEqual({
      samples: 2,
      runs: 2,
      list: [
        { channel: 0, start: 0, length: 1 },
        { channel: 0, start: 2, length: 1 },
      ],
    })
  })

  test("takes every magnitude of at least 1 of floating point", () => {
    const { fullScale } = measure(MONO, [1, 0, -1, 0, 1.5, 0, -2, 0, 0.9999999])
    expect(fullScale.samples).toBe(4)
    expect(fullScale.list.map((run) => run.start)).toEqual([0, 2, 4, 6])
  })

  // Two runs start at frame 1, one in each channel, and a third at frame 4.
  const THREE_RUNS = [0, 0, 1, -1, 0, -1, 0, -1, 1, 0, 1, 0]
  const FIRST = { channel: 0, start: 1, length: 1 }
  const SECOND = { channel: 1, start: 1, length: 3 }
  const THIRD = { channel: 0, start: 4, length: 2 }

  test("lists runs in the order they start, by channel within a frame", () => {
    expect(measure(STEREO, THREE_RUNS).fullScale).toEqual({ samples: 6, runs: 3, list: [FIRST, SECOND, THIRD] })
  })

  test("counts the runs it does not list", () => {
    expect(measure({ ...STEREO, keep: 2 }, THREE_RUNS).fullScale).toEqual({
      samples: 6,
      runs: 3,
      list: [FIRST, SECOND],
    })
    expect(measure({ ...STEREO, keep: 0 }, THREE_RUNS).fullScale).toEqual({ samples: 6, runs: 3, list: [] })
  })

  test("takes both ends in a row for one run", () => {
    expect(measure(MONO, [1, -1, 1]).fullScale).toEqual({
      samples: 3,
      runs: 1,
      list: [{ channel: 0, start: 0, length: 3 }],
    })
  })

  test("takes a run across the edge of a piece for one run", () => {
    expect(measure(MONO, [0, 1, 1], [1, 0]).fullScale).toEqual({
      samples: 3,
      runs: 1,
      list: [{ channel: 0, start: 1, length: 3 }],
    })
  })
})

describe("silence", () => {
  // Stretches of 2, 3 and 5 silent frames between sound.
  const THREE_STRETCHES = [1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1]
  const STRETCHES = [
    { start: 1, length: 2 },
    { start: 4, length: 3 },
    { start: 8, length: 5 },
  ]

  test("counts the silent frames at the head and at the tail", () => {
    const { silence } = measure(MONO, [0, 0, 0, 0, 0.5, -0.5, 0, 0, 0, 0, 0, 0, 0, 0])
    expect(silence.head).toBe(4)
    expect(silence.tail).toBe(8)
  })

  test("takes a frame for silent only where every channel is", () => {
    const { silence } = measure(STEREO, [0, 0, 0, 0.5, 5e-324, 0, 0, 0])
    expect(silence).toEqual({ head: 1, tail: 1 })
  })

  test("takes a magnitude under the level for silent, of either sign", () => {
    for (const loud of [0.001, -0.001]) {
      const { silence } = measure({ ...MONO, silentUnder: 0.001 }, [0.000999, -0.000999, loud, -0.000999, 0.000999])
      expect(silence).toEqual({ head: 2, tail: 2 })
    }
  })

  test("takes nothing for silent under a level of 0, and exactly 0 where no level is given", () => {
    expect(measure({ ...MONO, silentUnder: 0 }, [0]).silence).toEqual({ head: 0, tail: 0 })
    expect(measure(MONO, [0]).silence).toEqual({ head: 1, tail: 1 })
  })

  test("gives a silent sound as its head and its tail, with no stretch inside", () => {
    const { silence } = measure({ ...MONO, leastSilentFrames: 1 }, [0, 0, 0, 0, 0])
    expect(silence).toEqual({ head: 5, tail: 5, inside: { count: 0, list: [] } })
  })

  test("gives no head and no tail where nothing is silent", () => {
    expect(measure(MONO, [0.1, 0.2]).silence).toEqual({ head: 0, tail: 0 })
  })

  test("counts the stretches inside of at least the least length", () => {
    expect(measure({ ...MONO, leastSilentFrames: 3 }, THREE_STRETCHES).silence.inside).toEqual({
      count: 2,
      list: STRETCHES.slice(1),
    })
    expect(measure({ ...MONO, leastSilentFrames: 1 }, THREE_STRETCHES).silence.inside).toEqual({
      count: 3,
      list: STRETCHES,
    })
  })

  test("takes neither the head nor the tail for a stretch inside", () => {
    const { silence } = measure({ ...MONO, leastSilentFrames: 1 }, [0, 0, 1, 0, 1, 0, 0, 0])
    expect(silence).toEqual({ head: 2, tail: 3, inside: { count: 1, list: [{ start: 3, length: 1 }] } })
  })

  test("counts no stretch without a least length", () => {
    expect("inside" in measure(MONO, THREE_STRETCHES).silence).toBe(false)
  })

  test("takes a stretch across the edge of a piece for one stretch", () => {
    const { silence } = measure({ ...MONO, leastSilentFrames: 3 }, [1, 0, 0], [0, 0, 1])
    expect(silence.inside).toEqual({ count: 1, list: [{ start: 1, length: 4 }] })
  })

  test("caps the list of stretches and not their count", () => {
    const { silence } = measure({ ...MONO, leastSilentFrames: 1, keep: 1 }, THREE_STRETCHES)
    expect(silence.inside).toEqual({ count: 3, list: STRETCHES.slice(0, 1) })
  })
})

describe("a sound of no frames", () => {
  const NOTHING = { peak: 0, sum: 0, squares: 0 }

  test("measures nothing, with and without a least length", () => {
    const measured = measure(STEREO, [])
    expect(measured).toEqual({
      frames: 0,
      channels: [NOTHING, NOTHING],
      fullScale: { samples: 0, runs: 0, list: [] },
      silence: { head: 0, tail: 0 },
    })
    expect(measured.channels.some((channel) => "first" in channel || "last" in channel)).toBe(false)
    expect(measure({ ...STEREO, leastSilentFrames: 1 }).silence).toEqual({
      head: 0,
      tail: 0,
      inside: { count: 0, list: [] },
    })
  })
})

describe("measurePlain", () => {
  test("refuses channels and a number kept that are not whole or too few", () => {
    for (const wrong of [{ channels: 0 }, { channels: 1.5 }, { keep: -1 }, { keep: 0.5 }]) {
      let caught: unknown
      try {
        measurePlain({ ...MONO, ...wrong })
      } catch (error) {
        caught = error
      }
      expect(isToolError(caught) && caught.code).toBe("internal_error")
    }
  })
})
