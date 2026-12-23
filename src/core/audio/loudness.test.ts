import { describe, expect, test } from "bun:test"
import { isToolError } from "../errors"
import { type LoudnessHow, measureLoudness } from "./loudness"
import { feedTones, integersFrom, type Part, soundOf, takeCut } from "./tones.testing"

const TOLERANCE = 1e-6

/** A stretch in which every channel holds the same tone. */
function same(channels: number, seconds: number, hz: number, peak: number | undefined): Part {
  return { seconds, tones: Array.from({ length: channels }, () => [hz, peak] as const) }
}

function measured(how: LoudnessHow, parts: readonly Part[]) {
  const measure = measureLoudness(how)
  feedTones(how.rate, parts, measure.take)
  return measure.done()
}

/** How many blocks or windows a sound holds whole, how many are above the absolute gate and how many are kept. */
type Counts = [whole: number, above: number, kept: number]

type Case = {
  name: string
  rate: number
  weights: number[]
  parts: Part[]
  integrated?: number
  range?: number
  blocks: Counts
  windows: Counts
}

/** Five seconds of a tone of 997 Hz at full scale, at each of several rates. */
const FULL_SCALE: Case[] = [
  [48000, -3.010273605],
  [44100, -3.007511131],
  [96000, -3.027597563],
  [192000, -3.037345444],
  [8000, -2.996176818],
  [11025, -2.969274251],
  [22254, -2.981197699],
  [47952, -3.01027401],
  [32768, -2.996727308],
  [3364, -3.1003746],
].map(([rate, integrated]) => ({
  name: `997 Hz at full scale, ${rate} samples a second`,
  rate: rate!,
  weights: [1],
  parts: [same(1, 5, 997, 0)],
  integrated: integrated!,
  range: 0,
  blocks: [47, 47, 47],
  windows: [21, 21, 21],
}))

const TWO_LEVELS: Case = {
  name: "two levels at 11025",
  rate: 11025,
  weights: [1],
  parts: [same(1, 8, 997, -20), same(1, 8, 997, -32)],
  integrated: -25.713860009,
  range: 12.000000113,
  blocks: [157, 157, 157],
  windows: [131, 131, 131],
}

const THREE_LEVELS: Case = {
  name: "three levels at 22254",
  rate: 22254,
  weights: [1, 0, 1.41],
  parts: [same(3, 6, 440, -20), same(3, 7, 440, -29), same(3, 5, 440, -23.5)],
  integrated: -22.811651214,
  range: 8.999999738,
  blocks: [177, 177, 177],
  windows: [151, 151, 151],
}

const SILENCE_BETWEEN: Case = {
  name: "silence between",
  rate: 48000,
  weights: [1, 1],
  parts: [same(2, 2, 1000, -12), same(2, 6, 1000, undefined), same(2, 2.5, 1000, -18)],
  integrated: -14.650996261,
  range: 12.532476825,
  blocks: [102, 46, 45],
  windows: [76, 46, 45],
}

const CASES: Case[] = [
  ...FULL_SCALE,
  TWO_LEVELS,
  THREE_LEVELS,
  SILENCE_BETWEEN,
  {
    name: "one block",
    rate: 48000,
    weights: [1],
    parts: [same(1, 0.4, 1000, -6)],
    integrated: -9.0038955,
    blocks: [1, 1, 1],
    windows: [0, 0, 0],
  },
  {
    name: "one window",
    rate: 44100,
    weights: [1],
    parts: [same(1, 3, 1000, -6)],
    integrated: -9.000849282,
    range: 0,
    blocks: [27, 27, 27],
    windows: [1, 1, 1],
  },
  {
    name: "too short",
    rate: 48000,
    weights: [1],
    parts: [same(1, 0.2, 1000, -6)],
    blocks: [0, 0, 0],
    windows: [0, 0, 0],
  },
  {
    name: "all silent",
    rate: 48000,
    weights: [1],
    parts: [same(1, 4, 1000, undefined)],
    blocks: [37, 0, 0],
    windows: [11, 0, 0],
  },
  {
    name: "under the gate",
    rate: 48000,
    weights: [1],
    parts: [same(1, 4, 1000, -80)],
    blocks: [37, 0, 0],
    windows: [11, 0, 0],
  },
]

describe("the loudness of a sound", () => {
  test.each(CASES.map((one) => [one.name, one] as const))("%s", (_, one) => {
    const { blocks, windows } = measured({ rate: one.rate, weights: one.weights }, one.parts)
    expect([blocks.whole, blocks.above, blocks.kept]).toEqual(one.blocks)
    expect([windows.whole, windows.above, windows.kept]).toEqual(one.windows)
    if (one.integrated === undefined) expect("integrated" in blocks).toBe(false)
    else expect(Math.abs(blocks.integrated! - one.integrated)).toBeLessThan(TOLERANCE)
    if (one.range === undefined) {
      expect("range" in windows).toBe(false)
      expect("low" in windows).toBe(false)
      expect("high" in windows).toBe(false)
    } else expect(Math.abs(windows.range! - one.range)).toBeLessThan(TOLERANCE)
  })

  test.each([
    ["three levels at 22254", THREE_LEVELS],
    ["silence between", SILENCE_BETWEEN],
  ])("is the same to the last bit however %s is cut", (_, one) => {
    const how = { rate: one.rate, weights: one.weights }
    const channels = one.weights.length
    const sound = soundOf(one.rate, one.parts)
    const cut = (nextFrames: () => number) => {
      const measure = measureLoudness(how)
      takeCut(sound, channels, measure.take, nextFrames)
      return measure.done()
    }
    const whole = cut(() => sound.length)
    let single = 0
    expect(cut(() => (single++ < 3000 ? 1 : sound.length))).toEqual(whole)
    expect(cut(() => 4410)).toEqual(whole)
    const next = integersFrom(1)
    let pieces = 0
    expect(cut(() => (pieces++ % 5 === 0 ? 0 : next() % 9000))).toEqual(whole)
  })

  test("leaves a channel of weight 0 out", () => {
    const first = same(1, 4, 997, -20)
    const both: Part = { seconds: 4, tones: [...first.tones, [3000, 0]] }
    expect(measured({ rate: 48000, weights: [1, 0] }, [both])).toEqual(measured({ rate: 48000, weights: [1] }, [first]))
  })

  test.each([
    [[1, 1], 2],
    [[1, 1.41], 2.41],
  ])("weighs the channels by %p", (weights, sum) => {
    const one = measured({ rate: 48000, weights: [1] }, [same(1, 4, 997, -20)])
    const two = measured({ rate: 48000, weights }, [same(2, 4, 997, -20)])
    const rise = two.blocks.integrated! - one.blocks.integrated!
    expect(Math.abs(rise - 10 * Math.log10(sum))).toBeLessThan(1e-9)
  })

  test("counts the frames handed over", () => {
    const measure = measureLoudness({ rate: 48000, weights: [1, 1] })
    measure.take(new Float64Array(200))
    measure.take(new Float64Array(0))
    measure.take(new Float64Array(6))
    expect(measure.done().frames).toBe(103)
  })

  test.each([
    ["a rate under the least one", { rate: 3363, weights: [1] }],
    ["a rate that is no whole number", { rate: 48000.5, weights: [1] }],
    ["no channel", { rate: 48000, weights: [] }],
    ["a negative weight", { rate: 48000, weights: [-1] }],
    ["a weight that is no number", { rate: 48000, weights: [Number.NaN] }],
    ["a weight over 2", { rate: 48000, weights: [2.5] }],
    ["the largest number as a weight", { rate: 48000, weights: [Number.MAX_VALUE] }],
  ])("refuses %s", (_, how) => {
    let thrown: unknown
    try {
      measureLoudness(how)
    } catch (error) {
      thrown = error
    }
    expect(isToolError(thrown) && thrown.code).toBe("internal_error")
  })
})
