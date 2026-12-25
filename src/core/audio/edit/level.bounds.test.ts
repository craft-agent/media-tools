import { describe, expect, test } from "bun:test"
import { metersOf } from "../meters"
import { failureOf, soundOf } from "./edit.testing"
import { leveled, type Level } from "./level"

/** Two neighbouring samples of full scale among zeros, between which the true peak lies over the sample peak. */
const PAIR = [0, 0, 1, 1, 0, 0]

/** The true peak the meters of a read give of a sound of one channel. */
function truePeakRead(samples: number[]): number {
  const sound = soundOf(1, samples)
  const meters = metersOf(sound, { args: {}, limit: 1 })
  meters.take(sound.samples)
  return meters.done().parts.true_peak.level!
}

describe("the bound of a gain", () => {
  test.each<[magnitude: number, target: number, decibels: number]>([
    [1, -200, -200],
    [0.00001, 100, 200],
  ])("is taken as far as it goes: a sample of %d to %d", async (magnitude, target, decibels) => {
    const made = await leveled(soundOf(1, [magnitude]), { measure: "peak", target })
    expect(made).toMatchObject({ decibels, after: target, reached: true })
  })

  test.each<[said: string, samples: number[], level: Level, message: string, details: object]>([
    [
      "the gain the target takes",
      [1.001],
      { measure: "peak", target: -200 },
      "The level takes a gain of -200.01 dB, and a gain is from -200 to 200 dB.",
      { measure: "peak", measure_before: 0.01, decibels: -200.01 },
    ],
    [
      "the gain the target takes beside a ceiling that does not hold it",
      [1.001],
      { measure: "peak", target: -200, ceiling: 100 },
      "The level takes a gain of -200.01 dB, and a gain is from -200 to 200 dB.",
      { measure: "peak", measure_before: 0.01, decibels: -200.01 },
    ],
    [
      "the gain the ceiling allows",
      [1.003],
      { measure: "peak", target: 3.5, ceiling: -200 },
      "Holding the true peak to the ceiling takes a gain of -200.03 dB, and a gain is from -200 to 200 dB.",
      { measure: "peak", measure_before: 0.03, true_peak_before: 0.03, decibels: -200.03 },
    ],
    [
      "the gain the ceiling allows of a true peak over the sample peak",
      PAIR,
      { measure: "peak", target: 0, ceiling: -200 },
      "Holding the true peak to the ceiling takes a gain of -201.91 dB, and a gain is from -200 to 200 dB.",
      { measure: "peak", measure_before: 0, true_peak_before: truePeakRead(PAIR), decibels: -201.91 },
    ],
  ])("is not passed, and the refusal says whose gain it is: %s", async (_, samples, level, message, details) => {
    const sound = soundOf(1, samples)
    const error = await failureOf(leveled(sound, level))
    expect(error).toMatchObject({ code: "invalid_argument", message })
    expect((error as { details: unknown }).details).toStrictEqual(details)
    expect([...sound.samples]).toEqual(samples)
  })
})

describe("a peak beside a ceiling", () => {
  test.each<[ceiling: number, decibels: number, after: number, reached: boolean]>([
    [-1.01, 5.01, -1.01, true],
    [-1.02, 5, -1.02, false],
  ])("under %d dBTP is reached within a hundredth of its target and no further", async (ceiling, ...expected) => {
    const [decibels, after, reached] = expected
    const made = await leveled(soundOf(1, [0.5]), { measure: "peak", target: -1, ceiling })
    expect(made).toMatchObject({ decibels, after, reached, limited: true })
  })
})
