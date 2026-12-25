import { describe, expect, test } from "bun:test"
import type { LoudnessMeasure } from "./loudness"
import type { PlainMeasure } from "./plain"
import {
  channelsOf,
  fullScaleOf,
  loudnessShaped,
  overallOf,
  peakOf,
  rmsOf,
  rmsOfMean,
  secondsOf,
  silenceOf,
} from "./shaped"
import type { TruePeak } from "./truepeak"

/** Two channels of 4 frames: a square wave of a half on the left, and nothing on the right. */
const PLAIN: PlainMeasure = {
  frames: 4,
  channels: [
    { peak: 0.5, sum: 1, squares: 1, first: 0.5, last: -0.5 },
    { peak: 0, sum: 0, squares: 0, first: 0, last: 0 },
  ],
  fullScale: { samples: 3, runs: 2, list: [{ channel: 0, start: 1, length: 2 }] },
  silence: { head: 1, tail: 2, inside: { count: 3, list: [{ start: 2, length: 1 }] } },
}

/** The true peaks of the two channels of `PLAIN`. */
const TRUE_PEAKS: TruePeak[] = [
  { sample: 0.5, between: 0.6, peak: 0.6 },
  { sample: 0, between: 0, peak: 0 },
]

describe("a peak", () => {
  test("is its magnitude and its level, rounded up", () => {
    expect(peakOf(0.5)).toEqual({ magnitude: 0.5, level: -6.02 })
    // -6.0206 dBFS rounds up to -6.02, and 0.0000087 dB to 0.01.
    expect(peakOf(1.000001)).toEqual({ magnitude: 1.000001, level: 0.01 })
  })

  test("of a magnitude of 0 has no level", () => {
    expect(peakOf(0)).toEqual({ magnitude: 0, absent: { level: "A magnitude of 0 has no level." } })
  })
})

describe("an RMS level", () => {
  test("is that of the mean square, to the nearest", () => {
    expect(rmsOf(1, 4, 0.5)).toEqual({ level: -6.02 })
    expect(rmsOf(4, 4, 1)).toEqual({ level: 0 })
  })

  test("of a mean square of 0 has no level", () => {
    expect(rmsOf(0, 4, 0)).toEqual({ absent: { level: "A mean square of 0 has no level." } })
  })

  test("of samples whose squares are 0 as numbers says so, and not that they are 0", () => {
    const absent = {
      level: "The samples are so small that their squares are 0 as numbers, so their mean square has no level.",
    }
    // The square of 1e-200 is under the smallest number there is.
    const small = 1e-200
    expect(small * small).toBe(0)
    expect(rmsOf(small * small, 1, small)).toEqual({ absent })
    const plain: PlainMeasure = {
      ...PLAIN,
      channels: [{ peak: small, sum: small, squares: 0, first: small, last: small }],
    }
    const truePeaks = [{ sample: small, between: 0, peak: small }]
    expect(overallOf(plain, truePeaks)).toEqual({
      peak: { magnitude: small, level: -4000 },
      true_peak: { level: -4000 },
      rms: { absent },
    })
    expect(channelsOf(plain, truePeaks)[0]!.rms).toEqual({ absent })
  })
})

test("an RMS level of a mean square says of one of 0 whether the samples are all 0", () => {
  expect(rmsOfMean(0.25, false)).toEqual({ level: -6.02 })
  expect(rmsOfMean(0, true)).toEqual({ absent: { level: "A mean square of 0 has no level." } })
  expect(rmsOfMean(0, false)).toEqual({
    absent: {
      level: "The samples are so small that their squares are 0 as numbers, so their mean square has no level.",
    },
  })
})

test("the seconds of samples are to the microsecond", () => {
  expect([secondsOf(1, 48_000), secondsOf(3, 8000), secondsOf(0, 8000)]).toEqual([0.000021, 0.000375, 0])
})

describe("the parts of the sound's samples", () => {
  test("over all channels take the largest peaks, and the squares of all samples", () => {
    expect(overallOf(PLAIN, TRUE_PEAKS)).toEqual({
      peak: { magnitude: 0.5, level: -6.02 },
      true_peak: { level: -4.43 },
      rms: { level: -9.03 },
    })
  })

  test("of each channel give its mean and its first and last sample too", () => {
    expect(channelsOf(PLAIN, TRUE_PEAKS)).toEqual([
      {
        peak: { magnitude: 0.5, level: -6.02 },
        true_peak: { level: -4.43 },
        rms: { level: -6.02 },
        dc: 0.25,
        first: 0.5,
        last: -0.5,
      },
      {
        peak: { magnitude: 0, absent: { level: "A magnitude of 0 has no level." } },
        true_peak: { absent: { level: "A magnitude of 0 has no level." } },
        rms: { absent: { level: "A mean square of 0 has no level." } },
        dc: 0,
        first: 0,
        last: 0,
      },
    ])
  })

  test("bring the mean to six decimals", () => {
    const plain: PlainMeasure = { ...PLAIN, frames: 3, channels: [PLAIN.channels[0]!] }
    expect(channelsOf(plain, TRUE_PEAKS)[0]!.dc).toBe(0.333333)
  })

  test("count the runs' starts from the sound's first sample, by the store's rule", () => {
    const list = [{ channel: 0, start: 11, length: 2 }]
    expect(fullScaleOf(PLAIN, { numbers: "whole", bits: 24 }, 10)).toEqual({
      rule: "whole",
      bits: 24,
      samples: 3,
      runs: 2,
      list,
    })
    for (const store of [{ numbers: "floating" } as const, undefined]) {
      expect(fullScaleOf(PLAIN, store, 10)).toEqual({ rule: "magnitude", samples: 3, runs: 2, list })
    }
  })

  test("tell the silence in samples and seconds, its stretches from the sound's first sample", () => {
    expect(silenceOf(PLAIN, { rate: 1000, start: 100, under: -50, leastSilentFrames: 1 })).toEqual({
      under: -50,
      head: { samples: 1, seconds: 0.001 },
      tail: { samples: 2, seconds: 0.002 },
      inside: {
        min: { samples: 1, seconds: 0.001 },
        count: 3,
        list: [{ start: 102, samples: 1, seconds: 0.001 }],
      },
    })
  })

  test("say the silence is digital where no level was given, with nothing inside where no length was", () => {
    const plain: PlainMeasure = { ...PLAIN, silence: { head: 0, tail: 0 } }
    expect(silenceOf(plain, { rate: 1000, start: 0 })).toEqual({
      digital: true,
      head: { samples: 0, seconds: 0 },
      tail: { samples: 0, seconds: 0 },
    })
  })
})

describe("the loudness and its range", () => {
  const measured: LoudnessMeasure = {
    frames: 480_000,
    blocks: { whole: 97, above: 90, kept: 80, gate: -33.456, integrated: -23.004 },
    windows: { whole: 71, above: 70, kept: 60, gate: -43.444, low: -30.754, high: -23.491, range: 7.263 },
  }

  test("are rounded to two decimals, the range as the meter gives it", () => {
    expect(loudnessShaped({ channels: 2, rate: 48_000, weights: [1, 1] }, measured)).toEqual({
      loudness: {
        method: "itu_r_bs_1770_5",
        integrated: -23,
        k_weighting: "printed",
        weights: [1, 1],
        blocks: { whole: 97, above: 90, kept: 80, relative_gate: -33.46 },
      },
      loudness_range: {
        method: "ebu_tech_3342",
        range: 7.26,
        low: -30.75,
        high: -23.49,
        windows: { whole: 71, above: 70, kept: 60, relative_gate: -43.44 },
      },
      notRun: [],
    })
  })

  test("say at another rate than 48,000 that the filters were transformed", () => {
    expect(loudnessShaped({ channels: 1, rate: 44_100, weights: [1] }, measured).loudness.k_weighting).toBe(
      "transformed",
    )
  })

  test.each([
    [
      { frames: 100, blocks: { whole: 0, above: 0, kept: 0 }, windows: { whole: 0, above: 0, kept: 0 } },
      ["too_short", "too_short"],
      "The sound holds 100 samples, fewer than one block of 400 milliseconds.",
      "The sound holds 100 samples, fewer than one window of 3 seconds.",
    ],
    [
      { frames: 9, blocks: { whole: 7, above: 0, kept: 0 }, windows: { whole: 2, above: 0, kept: 0 } },
      ["under_the_gate", "under_the_gate"],
      "None of the sound's 7 blocks is above the gate at -70 LUFS.",
      "None of the sound's 2 windows is at or above the gate at -70 LUFS.",
    ],
    [
      { frames: 9, blocks: { whole: 1234, above: 0, kept: 0 }, windows: { whole: 1, above: 0, kept: 0 } },
      ["under_the_gate", "under_the_gate"],
      "None of the sound's 1,234 blocks is above the gate at -70 LUFS.",
      "The sound's one window is not at or above the gate at -70 LUFS.",
    ],
    [
      { frames: 24_000, blocks: { whole: 1, above: 0, kept: 0 }, windows: { whole: 0, above: 0, kept: 0 } },
      ["under_the_gate", "too_short"],
      "The sound's one block is not above the gate at -70 LUFS.",
      "The sound holds 24,000 samples, fewer than one window of 3 seconds.",
    ],
    [
      { frames: 1, blocks: { whole: 0, above: 0, kept: 0 }, windows: { whole: 0, above: 0, kept: 0 } },
      ["too_short", "too_short"],
      "The sound holds 1 sample, fewer than one block of 400 milliseconds.",
      "The sound holds 1 sample, fewer than one window of 3 seconds.",
    ],
  ] as const)("say why a meter gave no number: %#", (meter, reasons, integrated, range) => {
    const shaped = loudnessShaped({ channels: 1, rate: 8000, weights: [1] }, meter)
    expect(shaped.loudness).toEqual({
      method: "itu_r_bs_1770_5",
      k_weighting: "transformed",
      weights: [1],
      blocks: meter.blocks,
      absent: { integrated },
    })
    expect(shaped.loudness_range).toEqual({ method: "ebu_tech_3342", windows: meter.windows, absent: { range } })
    expect(shaped.notRun).toEqual([
      { what: "loudness", reason: reasons[0], detail: integrated },
      { what: "loudness_range", reason: reasons[1], detail: range },
    ])
  })

  test.each([
    [
      { channels: 6, rate: 1000 },
      "unknown_layout",
      "The stream has 6 channels and names no layout the package knows, so which of them is a surround, and which carries low frequencies alone, is not known.",
    ],
    [
      { channels: 1, rate: 1000 },
      "unknown_layout",
      "The stream has 1 channel and names no layout the package knows, so whether it is a surround, or carries low frequencies alone, is not known.",
    ],
    [
      { channels: 1, rate: 3000, weights: [1] },
      "low_rate",
      "The stream has 3,000 samples a second, and the K-weighting is given from 3,364 on: under that, half the rate is under the frequency its shelf turns at.",
    ],
    [
      { channels: 2, rate: 1, weights: [1, 1] },
      "low_rate",
      "The stream has 1 sample a second, and the K-weighting is given from 3,364 on: under that, half the rate is under the frequency its shelf turns at.",
    ],
  ] as const)("say why no meter ran: %#", (asked, reason, detail) => {
    const weights = "weights" in asked ? { weights: [...asked.weights] } : {}
    expect(loudnessShaped(asked)).toEqual({
      loudness: { method: "itu_r_bs_1770_5", ...weights, absent: { integrated: detail } },
      loudness_range: { method: "ebu_tech_3342", absent: { range: detail } },
      notRun: [
        { what: "loudness", reason, detail },
        { what: "loudness_range", reason, detail },
      ],
    })
  })
})
