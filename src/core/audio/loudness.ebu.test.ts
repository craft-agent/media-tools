import { describe, expect, test } from "bun:test"
import { measureLoudness } from "./loudness"
import { feedTones, type Part } from "./tones.testing"

/**
 * The signals EBU Tech 3341 and Tech 3342 describe as tones, written again here. The files of the EBU's own set are
 * not used and may not be copied.
 */

const RATE = 48000

/** How far a reading may lie from the one written here. */
const TOLERANCE = 1e-6

/** A stretch in which both channels hold the same tone of 1000 Hz. */
function both(seconds: number, peak: number): Part {
  return {
    seconds,
    tones: [
      [1000, peak],
      [1000, peak],
    ],
  }
}

const STEREO_WEIGHTS = [1, 1]

function measured(parts: readonly Part[], weights: readonly number[]) {
  const measure = measureLoudness({ rate: RATE, weights })
  feedTones(RATE, parts, measure.take)
  return measure.done()
}

/** The five channels of Tech 3341, case 6, with the weight and the peak of each. */
const FIVE_WEIGHTS = [1, 1, 1, 1.41, 1.41]
const FIVE_CHANNELS: Part = { seconds: 20, tones: [-28, -28, -24, -30, -30].map((peak) => [1000, peak] as const) }

describe("integrated loudness", () => {
  test.each<[string, Part[], number[], number, number]>([
    ["Tech 3341, 1", [both(20, -23)], STEREO_WEIGHTS, -23, -22.993300321],
    ["Tech 3341, 2", [both(20, -33)], STEREO_WEIGHTS, -33, -32.993300103],
    ["Tech 3341, 3", [both(10, -36), both(60, -23), both(10, -36)], STEREO_WEIGHTS, -23, -23.013871897],
    [
      "Tech 3341, 4",
      [both(10, -72), both(10, -36), both(60, -23), both(10, -36), both(10, -72)],
      STEREO_WEIGHTS,
      -23,
      -23.013871897,
    ],
    ["Tech 3341, 5", [both(20, -26), both(20.1, -20), both(20, -26)], STEREO_WEIGHTS, -23, -22.978658447],
    ["Tech 3341, 6", [FIVE_CHANNELS], FIVE_WEIGHTS, -23, -23.016270687],
  ])("%s", (_, parts, weights, expected, reading) => {
    const { integrated } = measured(parts, weights).blocks
    expect(Math.abs(integrated! - expected)).toBeLessThanOrEqual(0.1)
    expect(Math.abs(integrated! - reading)).toBeLessThan(TOLERANCE)
  })
})

describe("loudness range", () => {
  test.each<[string, Part[], number, number]>([
    ["Tech 3342, 1", [both(20, -20), both(20, -30)], 10, 9.999993877],
    ["Tech 3342, 2", [both(20, -20), both(20, -15)], 5, 5.000001641],
    ["Tech 3342, 3", [both(20, -40), both(20, -20)], 20, 20.000009282],
    ["Tech 3342, 4", [both(20, -50), both(20, -35), both(20, -20), both(20, -35), both(20, -50)], 15, 14.999987553],
  ])("%s", (_, parts, expected, reading) => {
    const { range } = measured(parts, STEREO_WEIGHTS).windows
    expect(Math.abs(range! - expected)).toBeLessThanOrEqual(1)
    expect(Math.abs(range! - reading)).toBeLessThan(TOLERANCE)
  })
})
