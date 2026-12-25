import { describe, expect, test } from "bun:test"
import { LEAST_K_WEIGHTED_RATE } from "../kweighting"
import { weightsOf } from "../layouts"
import { magnitudeOf } from "../level"
import { metersOf } from "../meters"
import { peakOf } from "../shaped"
import { SQUARE, soundOf } from "./edit.testing"
import { gained } from "./gain"
import { leveled, type Level } from "./level"
import type { Sound } from "./sound"

/** A sound that has a loudness. */
const loud = () => soundOf(1, SQUARE)

/** The same with one sample far over the rest, so its peak lies far over its loudness. */
const spiked = () =>
  soundOf(
    1,
    SQUARE.map((sample, index) => (index === 30_000 ? 0.9 : sample)),
  )

/** The largest magnitude among the samples of a sound. */
const largestOf = ({ samples }: Sound) => samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0)

/** Numbers between 0 and 1 that look random, the same ones in the same order each time. */
const pseudoRandom = () => {
  let seed = 1
  return () => {
    seed = (seed * 48_271) % 2_147_483_647
    return seed / 2_147_483_647
  }
}

describe("a level of the sample peak", () => {
  const source = () => soundOf(1, [0.5, -0.25, 0.125, 0])

  test("is reached by the gain of the target less the peak before, as a read gives it", async () => {
    const made = await leveled(source(), { measure: "peak", target: -1 })
    expect(made).toMatchObject({ before: -6.02, decibels: 5.02, after: -1, reached: true, limited: false })
    expect(made).not.toHaveProperty("truePeak")
    const byHand = gained(source(), 5.02).samples
    expect([...made.sound.samples].every((sample, index) => Object.is(sample, byHand[index]))).toBe(true)
  })

  test("that the sound has already changes nothing", async () => {
    const made = await leveled(source(), { measure: "peak", target: -6.02 })
    expect(made).toMatchObject({ before: -6.02, decibels: 0, after: -6.02, reached: true })
    expect(made.sound.samples).toEqual(source().samples)
  })

  test("is never read over, whatever the peak and the target", async () => {
    const next = pseudoRandom()
    for (let done = 0; done < 400; done++) {
      const magnitude = next() * 2
      const target = Math.round(next() * 6000 - 4000) / 100
      const { after, reached } = await leveled(soundOf(1, [magnitude]), { measure: "peak", target })
      const held = after <= target && target - after <= 0.01 + 1e-9
      expect([magnitude, target, after, held, reached]).toEqual([magnitude, target, after, true, true])
    }
  })

  test.each<[said: string, level: Level]>([
    ["true peak to 0 dBTP", { measure: "true_peak", target: 0 }],
    ["peak to 0 dBFS under a ceiling of 0 dBTP", { measure: "peak", target: 0, ceiling: 0 }],
  ])("of a single sample of full scale changes nothing: %s", async (_, level) => {
    const samples = [0, 0, 1, 0, 0]
    const made = await leveled(soundOf(1, samples), level)
    expect(made).toMatchObject({ before: 0, decibels: 0, after: 0, reached: true, limited: false })
    expect([...made.sound.samples]).toEqual(samples)
  })

  test("takes a hundredth less where the difference of the two would read over", async () => {
    const target = -1
    const firstOf = (magnitude: number) => (Math.round(target * 100) - Math.round(peakOf(magnitude).level! * 100)) / 100
    // Found by search: the first magnitude of a step of 1/100,000 whose gain by the difference reads over the target.
    const magnitude = Array.from({ length: 100_000 }, (_, index) => (index + 1) / 100_000).find(
      (each) => peakOf(each * magnitudeOf(firstOf(each))).level! > target,
    )!
    expect(magnitude).toBeDefined()
    const made = await leveled(soundOf(1, [magnitude]), { measure: "peak", target })
    expect(made.decibels).toBe(Math.round(firstOf(magnitude) * 100 - 1) / 100)
    expect(made).toMatchObject({ after: -1.01, reached: true, limited: false })
  })
})

describe("a level of the true peak", () => {
  test("is reached where the true peak lies over the sample peak, of the channel that has the largest", async () => {
    const stereo = soundOf(
      2,
      SQUARE.flatMap((sample) => [sample / 2, sample]),
    )
    const made = await leveled(stereo, { measure: "true_peak", target: -1 })
    expect(made.before).toBeGreaterThan(peakOf(0.25).level!)
    expect(made.after).toBeLessThanOrEqual(-1)
    expect(made.after).toBeGreaterThanOrEqual(-1.01)
    expect(made.reached).toBe(true)
    expect(peakOf(largestOf(made.sound)).level!).toBeLessThan(made.after)
  })

  test("takes a hundredth less where the difference of the two would read over, with no ceiling", async () => {
    const made = await leveled(soundOf(1, [0.0001]), { measure: "true_peak", target: -1 })
    expect(made).toMatchObject({ before: -80, decibels: 78.99, after: -1.01, reached: true, limited: false })
  })
})

describe("a level of the loudness", () => {
  /** The integrated loudness the meters of a read give of a sound. */
  const readOf = ({ rate, channels, samples }: Sound, weights: readonly number[] = [1]) => {
    const meters = metersOf({ rate, channels }, { args: {}, limit: 1, weights })
    meters.take(samples)
    return meters.done().parts.loudness.integrated!
  }

  test("weighs the channels of a sound by the names it gives them", async () => {
    const names = ["FL", "FR", "FC", "LFE", "BL", "BR"] as const
    const surround = () =>
      soundOf(
        6,
        SQUARE.flatMap((sample) => names.map((_, channel) => sample / (channel + 1))),
        names,
      )
    const before = readOf(surround(), weightsOf(names))
    const made = await leveled(surround(), { measure: "loudness", target: -23 })
    expect(made).toMatchObject({ before, after: -23, reached: true })
  })

  test("is taken of a sound of the least rate the K-weighting is given at", async () => {
    const slow = () => ({ ...loud(), rate: LEAST_K_WEIGHTED_RATE })
    const before = readOf(slow())
    const made = await leveled(slow(), { measure: "loudness", target: -23 })
    expect(made).toMatchObject({ before, after: -23, reached: true })
  })

  test("is reached by the gain of the target less the loudness a read gives", async () => {
    const before = readOf(loud())
    const made = await leveled(loud(), { measure: "loudness", target: -23 })
    expect(made).toMatchObject({ before, after: -23, reached: true, limited: false })
    expect(made.decibels).toBe(Math.round((-23 - before) * 100) / 100)
    expect(readOf(made.sound)).toBe(-23)
  })

  // The gain brings the quietest blocks, those of the softer last third, under the gate at -70 LUFS, so the loudness
  // after is of the blocks left and reads over the target: of nine of the 12 by a hundredth where the third is at
  // 0.99, and of ten by two hundredths where it is at 0.98.
  test.each<[softer: number, target: number, after: number, reached: boolean]>([
    [0.99, -69.97, -69.96, true],
    [0.98, -69.91, -69.89, false],
  ])("with a last third at %d, brought to %d, is not held under it", async (softer, target, after, reached) => {
    const samples = SQUARE.map((sample, index) => (index < 48_000 ? sample : sample * softer))
    const made = await leveled(soundOf(1, samples), { measure: "loudness", target })
    expect(made).toMatchObject({ after, reached })
    expect(made.decibels).toBe(Math.round((target - made.before) * 100) / 100)
  })

  test("under a ceiling that does not bind is as without one, with the true peak given", async () => {
    const free = await leveled(loud(), { measure: "loudness", target: -23 })
    const under = await leveled(loud(), { measure: "loudness", target: -23, ceiling: 0 })
    const { truePeak, ...rest } = under
    expect(rest).toEqual(free)
    expect(truePeak!.after).toBeLessThan(0)
    expect(truePeak!.after).toBeGreaterThan(truePeak!.before - 30)
  })

  test.each(["loudness", "peak"] as const)("of the %s stops at a ceiling that binds", async (measure) => {
    const ceiling = -3
    const allowed = await leveled(spiked(), { measure: "true_peak", target: ceiling })
    const made = await leveled(spiked(), { measure, target: 0, ceiling })
    expect(made).toMatchObject({ decibels: allowed.decibels, limited: true, reached: false })
    expect(made.truePeak!.before).toBe(allowed.before)
    expect(made.truePeak!.after).toBeLessThanOrEqual(ceiling)
    expect(made.truePeak!.after).toBeGreaterThanOrEqual(ceiling - 0.01)
  })
})

describe("a ceiling of the true peak", () => {
  test("takes a hundredth less where the difference of the two would read over", async () => {
    // One sample of a ten-thousandth reads -80 to the digit, and the gain of 79 dB reads a last digit over -1.
    const made = await leveled(soundOf(1, [0.0001]), { measure: "peak", target: 0, ceiling: -1 })
    expect(made).toMatchObject({
      decibels: 78.99,
      after: -1.01,
      limited: true,
      truePeak: { before: -80, after: -1.01 },
    })
  })

  test("is never read over, whatever the sound and the ceiling", async () => {
    const next = pseudoRandom()
    let held = 0
    for (let done = 0; done < 400; done++) {
      const sound = soundOf(
        1,
        Array.from({ length: 64 }, () => next() * 2 - 1),
      )
      const ceiling = Math.round(next() * 3000 - 2400) / 100
      const { truePeak, limited } = await leveled(sound, { measure: "peak", target: 0, ceiling })
      const short = ceiling - truePeak!.after
      const within = short >= 0 && (!limited || short <= 0.01 + 1e-9)
      expect([done, ceiling, truePeak!.after, within]).toEqual([done, ceiling, truePeak!.after, true])
      if (limited) held++
    }
    expect(held).toBeGreaterThan(100)
  })
})

describe("the sound that comes back", () => {
  test("is the one handed in, with its samples", async () => {
    const sound = soundOf(1, [0.5])
    const { samples } = sound
    const made = await leveled(sound, { measure: "peak", target: -1 })
    expect(made.sound).toBe(sound)
    expect(made.sound.samples).toBe(samples)
  })
})
