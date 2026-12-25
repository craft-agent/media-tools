import { describe, expect, test } from "bun:test"
import { rated } from "./resample"

/** The change the tones go through, in samples a second. */
const FROM = 48_000
const TO = 44_100

/** Half the lower of the two rates, in hertz. */
const HALF = TO / 2

/** The amplitude of a tone that goes in: half of full scale. */
const AMPLITUDE = 0.5

/** The new frames left out of every measure at each end, since the ends ring into the silence outside the sound. */
const ENDS = Math.ceil((2 * 70) / (160 / 147)) + 8

/** The root of the mean of the squares of some samples. */
const rmsOf = (samples: Float64Array) =>
  Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length)

/** A ratio of magnitudes in decibels. */
const decibels = (ratio: number) => 20 * Math.log10(ratio)

/**
 * What comes out of a quarter of a second of a tone brought to the lower rate, away from its ends, in decibels: the
 * `gain` of the tone, found by least squares at its frequency; the `rest`, all that comes out beside that tone, under
 * the tone that came out; and `all` that comes out, under the tone that went in.
 */
async function measured(hertz: number): Promise<{ gain: number; rest: number; all: number }> {
  const samples = Float64Array.from(
    { length: FROM / 4 },
    (_, n) => AMPLITUDE * Math.sin((2 * Math.PI * hertz * n) / FROM),
  )
  const made = await rated({ rate: FROM, channels: 1, samples }, TO)
  const inner = made.samples.subarray(ENDS, made.samples.length - ENDS)
  const sines = inner.map((_, n) => Math.sin((2 * Math.PI * hertz * (ENDS + n)) / TO))
  const cosines = inner.map((_, n) => Math.cos((2 * Math.PI * hertz * (ENDS + n)) / TO))
  const dot = (one: Float64Array, other: Float64Array) => one.reduce((sum, value, n) => sum + value * other[n]!, 0)
  // The fit `A sin + B cos`: the two equations of its least squares, solved for A and B.
  const [ss, cc, sc] = [dot(sines, sines), dot(cosines, cosines), dot(sines, cosines)]
  const [ys, yc] = [dot(inner, sines), dot(inner, cosines)]
  const determinant = ss * cc - sc * sc
  const a = (ys * cc - yc * sc) / determinant
  const b = (yc * ss - ys * sc) / determinant
  const amplitude = Math.hypot(a, b)
  const left = inner.map((sample, n) => sample - (a * sines[n]! + b * cosines[n]!))
  return {
    gain: decibels(amplitude / AMPLITUDE),
    rest: decibels(rmsOf(left) / (amplitude / Math.SQRT2)),
    all: decibels(rmsOf(inner) / (AMPLITUDE / Math.SQRT2)),
  }
}

describe("the filter, held to what was measured of it", () => {
  // It comes out 0.007 dB down.
  test("leaves a tone at 0.9 of half the lower rate within 0.01 dB", async () => {
    expect(Math.abs((await measured(0.9 * HALF)).gain)).toBeLessThanOrEqual(0.01)
  })

  // It comes out 2.97 dB down.
  test("brings a tone at 0.936 of half the lower rate 3 dB down", async () => {
    const { gain } = await measured(0.936 * HALF)
    expect(gain).toBeGreaterThanOrEqual(-3.1)
    expect(gain).toBeLessThanOrEqual(-2.9)
  })

  // All else lies 125.8 dB under it.
  test("makes nothing beside a tone that lies less than 105 dB under it", async () => {
    expect((await measured(0.25 * HALF)).rest).toBeLessThanOrEqual(-105)
  })

  // It comes out 104.3 dB down.
  test("brings a tone at 1.006 of half the lower rate, which has no place in the output, 103 dB down", async () => {
    expect((await measured(1.006 * HALF)).all).toBeLessThanOrEqual(-103)
  })
})
