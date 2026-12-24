import { describe, expect, test } from "bun:test"
import { isToolError } from "../errors"
import { feedTones, integersFrom, type Part, soundOf, takeCut } from "./tones.testing"
import { measureTruePeak, PHASE_0, PHASE_1, type TruePeak } from "./truepeak"

function peaksOf(channels: number, sound: ArrayLike<number>): TruePeak[] {
  const measure = measureTruePeak(channels)
  measure.take(Float64Array.from(sound))
  return measure.done()
}

/** What the named coefficients are a whole number over. */
const UNIT = 8192

const zeros = (count: number): number[] => Array.from({ length: count }, () => 0)

/** A second reading of the filter from its named coefficients alone, in plain nested loops. */
function secondReading(sound: readonly number[]): number {
  const earlier = PHASE_0.length - 1
  const padded = [...zeros(earlier), ...sound, ...zeros(earlier)]
  const phases = [PHASE_0, PHASE_1, [...PHASE_1].reverse(), [...PHASE_0].reverse()]
  let most = 0
  for (let place = earlier; place < padded.length; place++) {
    for (const phase of phases) {
      let sum = 0
      for (let t = 0; t <= earlier; t++) sum += phase[t]! * padded[place - t]!
      most = Math.max(most, Math.abs(sum))
    }
  }
  return most / UNIT
}

/** A sample from -1 to 1, in steps of a millionth, made from the next whole number. */
const sampleFrom = (next: () => number): number => (next() % 2000001) / 1000000 - 1

/** The peaks of a sound of two channels handed over in pieces of the frames that `nextFrames` gives. */
function peaksOfCut(sound: Float64Array, nextFrames: () => number): TruePeak[] {
  const measure = measureTruePeak(2)
  takeCut(sound, 2, measure.take, nextFrames)
  return measure.done()
}

/** A 1 held for 50 samples that then falls to 0 over 50 in even steps: it starts at once and ends gently. */
const STARTS_AT_ONCE = Array.from({ length: 100 }, (_, at) => (at < 50 ? 1 : (99 - at) / 50))

describe("the true peak", () => {
  test.each([
    ["alone", [1]],
    ["after silence", [...zeros(20), 1]],
    ["before silence", [1, ...zeros(20)]],
  ])("of one sample of 1 %s", (_, sound) => {
    const [peaks] = peaksOf(1, sound)
    expect(peaks!.between).toBe(7964 / UNIT)
    expect(peaks!.peak).toBe(1)
  })

  test("reads the swing that the start and the end of a constant sound make", () => {
    const sound = Float64Array.from({ length: 100 }, () => 1)
    const [whole] = peaksOf(1, sound)
    expect(whole!.between).toBeGreaterThan(1)
    const measure = measureTruePeak(1)
    takeCut(sound, 1, measure.take, () => 3)
    expect(measure.done()[0]).toEqual(whole!)
  })

  test.each([
    ["start", STARTS_AT_ONCE],
    ["end", [...STARTS_AT_ONCE].reverse()],
  ])("reads the swing at the %s of a sound alone", (_, sound) => {
    const [peaks] = peaksOf(1, sound)
    expect(peaks!.between).toBe(secondReading(sound))
    expect(peaks!.between).toBeGreaterThan(1)
  })

  test("is what the named coefficients give, to the last bit", () => {
    const next = integersFrom(7)
    for (let round = 0; round < 300; round++) {
      const sound = Array.from({ length: 1 + (next() % 60) }, () => sampleFrom(next))
      expect(peaksOf(1, sound)[0]!.between).toBe(secondReading(sound))
    }
  })

  test("is read for each channel apart", () => {
    const left = Array.from({ length: 80 }, (_, at) => Math.sin(at))
    const right = Array.from({ length: 80 }, (_, at) => 0.5 * Math.sin(2.5 * at + 1))
    const interleaved = left.flatMap((sample, at) => [sample, right[at]!])
    expect(peaksOf(2, interleaved)).toEqual([...peaksOf(1, left), ...peaksOf(1, right)])
  })

  test("is the same however a sound is cut", () => {
    const next = integersFrom(3)
    const sound = Float64Array.from({ length: 2 * 4000 }, () => sampleFrom(next))
    const whole = peaksOfCut(sound, () => sound.length)
    expect(peaksOfCut(sound, () => 1)).toEqual(whole)
    expect(peaksOfCut(sound, () => 7)).toEqual(whole)
    let pieces = 0
    expect(peaksOfCut(sound, () => (pieces++ % 4 === 0 ? 0 : next() % 40))).toEqual(whole)
  })

  test("is the same for a piece longer than what is worked through at once", () => {
    const next = integersFrom(5)
    const sound = Float64Array.from({ length: 2 * 10000 }, () => 0.1 * sampleFrom(next))
    // Two full samples across the frame 4,096 of the first channel and two across the frame 8,192 of the second, so
    // the peak of each lies where what was before a slab is needed.
    for (const frame of [4095, 4096]) sound[2 * frame] = 1
    for (const frame of [8191, 8192]) sound[2 * frame + 1] = 1
    const whole = peaksOfCut(sound, () => 10000)
    expect(peaksOfCut(sound, () => 1)).toEqual(whole)
    expect(peaksOfCut(sound, () => 4096)).toEqual(whole)
  })

  test("of a sound of no frames is 0", () => {
    const silent = { sample: 0, between: 0, peak: 0 }
    expect(measureTruePeak(2).done()).toEqual([silent, silent])
  })

  test.each([0, 1.5])("refuses %p channels", (channels) => {
    let thrown: unknown
    try {
      measureTruePeak(channels)
    } catch (error) {
      thrown = error
    }
    expect(isToolError(thrown) && thrown.code).toBe("internal_error")
  })
})

const RATE = 48000

/** How far a reading in dB may lie from the one written here. */
const TOLERANCE_DB = 1e-5

/** Half a second of the same tone in two channels. */
function toneOf(hz: number, peak: number, phase: number): Part[] {
  return [
    {
      seconds: 0.5,
      tones: [
        [hz, peak, phase],
        [hz, peak, phase],
      ],
    },
  ]
}

const decibels = (magnitude: number): number => 20 * Math.log10(magnitude)

const HALF = -6.020599913
const OVER = 20 * Math.log10(1.41)

/** Each case with its tone, what the document expects in dBTP, and this reading's `between` and `sample` in dB, with a fade and without one. */
const CASES = [
  { name: "15", hz: 12000, peak: HALF, phase: 0, expected: -6, between: -6.217063, sample: -6.0206, sudden: -5.931989 },
  {
    name: "16",
    hz: 12000,
    peak: HALF,
    phase: 45,
    expected: -6,
    between: -5.975908,
    sample: -9.030899,
    sudden: -5.937951,
  },
  {
    name: "17",
    hz: 8000,
    peak: HALF,
    phase: 60,
    expected: -6,
    between: -6.313275,
    sample: -7.269987,
    sudden: -5.813103,
  },
  {
    name: "18",
    hz: 6000,
    peak: HALF,
    phase: 67.5,
    expected: -6,
    between: -6.026488,
    sample: -6.708292,
    sudden: -5.31834,
  },
  { name: "19", hz: 12000, peak: OVER, phase: 45, expected: 3, between: 3.029074, sample: -0.025917, sudden: 3.067031 },
]

describe("the true peak of the signals of EBU Tech 3341", () => {
  const read = (parts: Part[], fadeFrames?: number): TruePeak[] => {
    const measure = measureTruePeak(2)
    feedTones(RATE, parts, measure.take, { fadeFrames })
    return measure.done()
  }

  test.each(CASES)("Tech 3341, $name", (one) => {
    for (const peaks of read(toneOf(one.hz, one.peak, one.phase), 480)) {
      const over = decibels(peaks.peak) - one.expected
      expect(over).toBeLessThanOrEqual(0.2)
      expect(over).toBeGreaterThanOrEqual(-0.4)
      expect(Math.abs(decibels(peaks.between) - one.between)).toBeLessThan(TOLERANCE_DB)
      expect(Math.abs(decibels(peaks.sample) - one.sample)).toBeLessThan(TOLERANCE_DB)
    }
  })

  // With no fade the fourth, case 18, is outside the document's tolerance: the swing of a tone that starts at once.
  test.each(CASES)("Tech 3341, $name, starting at once, reads the swing of its start", (one) => {
    const sound = soundOf(RATE, toneOf(one.hz, one.peak, one.phase))
    for (const peaks of peaksOf(2, sound)) {
      expect(Math.abs(decibels(peaks.between) - one.sudden)).toBeLessThan(TOLERANCE_DB)
    }
  })
})
