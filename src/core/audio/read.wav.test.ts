import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { makePlace, runsOf, type Place } from "../programs/programs.testing"
import { fakeFfmpeg, fakeProbe, putWav, read } from "./read.testing"
import { PACKAGE_NOTE } from "./schemas"

let place: Place

beforeEach(() => {
  place = makePlace()
  // Both programs are there, and neither is to be run.
  fakeProbe(place)
  fakeFfmpeg(place, "exit 1")
})

afterEach(() => place.remove())

/** A square wave of ±0.5 of as many samples. */
const square = (samples: number) => Array.from({ length: samples }, (_, at) => (at % 2 === 0 ? 0.5 : -0.5))

describe("a WAV read by the package", () => {
  test("gives each part of a square wave of a half", async () => {
    const result = await read(place, { path: putWav(place, square(4000)) })
    const peak = { magnitude: 0.5, level: -6.02 }
    expect(result).toMatchObject({
      kind: "wav",
      samples: { decoded: 4000, start: 0, measured: 4000, seconds: 0.5 },
      peak,
      rms: { level: -6.02 },
      channels: [{ peak, rms: { level: -6.02 }, dc: 0, first: 0.5, last: -0.5 }],
      full_scale: { rule: "whole", bits: 16, samples: 0, runs: 0, list: [] },
      silence: { digital: true, head: { samples: 0, seconds: 0 }, tail: { samples: 0, seconds: 0 } },
      note: PACKAGE_NOTE,
      reported: [],
      failed: [],
    })
    expect(result.cut).toBeUndefined()
    expect(result.thresholds).toBeUndefined()
  })

  test("gives the mean of the samples and the first and last of them", async () => {
    const result = await read(place, { path: putWav(place, new Array(400).fill(0.25)) })
    expect(result.channels![0]).toMatchObject({ dc: 0.25, first: 0.25, last: 0.25, rms: { level: -12.04 } })
    expect(result.peak).toEqual({ magnitude: 0.25, level: -12.04 })
  })

  test("names a stream of whole numbers by their bits, with no codec and no word of loss", async () => {
    const result = await read(place, { path: putWav(place, square(8), { channels: 2 }) })
    expect(result.stream).toEqual({
      index: 0,
      sample_rate: 8000,
      channels: 2,
      decoded_by: "package",
      stored: "whole",
      bits: 16,
    })
  })

  test("names a stream of floating point with no bits", async () => {
    const result = await read(place, { path: putWav(place, square(8), { floating: true }) })
    expect(result.stream).toEqual({
      index: 0,
      sample_rate: 8000,
      channels: 1,
      decoded_by: "package",
      stored: "floating",
    })
  })

  test("names the layout the mask of its header names", async () => {
    const result = await read(place, { path: putWav(place, square(12), { channels: 6, mask: 0x3f }) })
    expect(result.stream?.channel_layout).toBe("5.1")
  })
})

describe("full scale in a WAV", () => {
  test("is the ends of the depth, for whole numbers", async () => {
    const result = await read(place, { path: putWav(place, [1, -1, 0.5, 1, 32_766 / 32_768]) })
    expect(result.full_scale).toEqual({
      rule: "whole",
      bits: 16,
      samples: 3,
      runs: 2,
      list: [
        { channel: 0, start: 0, length: 2 },
        { channel: 0, start: 3, length: 1 },
      ],
    })
  })

  test("is a magnitude of at least 1, for floating point", async () => {
    const result = await read(place, { path: putWav(place, [1.5, -1.25, 0.5, 1, 0.99], { floating: true }) })
    expect(result.full_scale).toEqual({
      rule: "magnitude",
      samples: 3,
      runs: 2,
      list: [
        { channel: 0, start: 0, length: 2 },
        { channel: 0, start: 3, length: 1 },
      ],
    })
  })
})

describe("a silent WAV", () => {
  const noLevel = { absent: { level: "A magnitude of 0 has no level." } }

  test.each([
    [24_000, "under_the_gate"],
    [800, "too_short"],
  ] as const)("of %p samples has no level, and is %s for a loudness", async (samples, reason) => {
    const result = await read(place, { path: putWav(place, new Array(samples).fill(0)) })
    expect(result.peak).toEqual({ magnitude: 0, ...noLevel })
    expect(result.true_peak).toEqual(noLevel)
    expect(result.rms).toEqual({ absent: { level: "A mean square of 0 has no level." } })
    expect(result.loudness?.integrated).toBeUndefined()
    expect(result.not_run.map((one) => [one.what, one.reason])).toEqual([
      ["loudness", reason],
      ["loudness_range", reason],
    ])
    expect(result.silence).toMatchObject({ head: { samples }, tail: { samples } })
  })
})

describe("the weights of a WAV's channels", () => {
  test.each([
    [1, undefined, [1]],
    [2, undefined, [1, 1]],
    [6, 0x3f, [1, 1, 1, 0, 1.41, 1.41]],
    [6, 0x60f, [1, 1, 1, 0, 1.41, 1.41]],
    // A mask that names other than the channels names none of them.
    [2, 4, [1, 1]],
  ])("are those of %p channels with the mask %p", async (channels, mask, weights) => {
    const path = putWav(place, square(channels * 10), { channels, mask })
    expect((await read(place, { path })).loudness?.weights).toEqual(weights)
  })

  test.each([undefined, 3])("are not known of six channels with the mask %p", async (mask) => {
    const result = await read(place, { path: putWav(place, square(60), { channels: 6, mask }) })
    expect(result.stream?.channel_layout).toBeUndefined()
    expect(result.loudness?.weights).toBeUndefined()
    expect(result.not_run.map((one) => [one.what, one.reason])).toEqual([
      ["loudness", "unknown_layout"],
      ["loudness_range", "unknown_layout"],
    ])
  })

  test("give no loudness at 3,000 samples a second", async () => {
    const result = await read(place, { path: putWav(place, square(12_000), { rate: 3000 }) })
    expect(result.loudness).toEqual({
      method: "itu_r_bs_1770_5",
      weights: [1],
      absent: { integrated: result.not_run[0]!.detail },
    })
    expect(result.not_run.map((one) => one.reason)).toEqual(["low_rate", "low_rate"])
    expect(result.peak?.level).toBe(-6.02)
  })
})

test("no program is run for a WAV the package reads", async () => {
  const result = await read(place, { path: putWav(place, square(400)) })
  expect(result.programs).toEqual([])
  expect([runsOf(place.bin, "ffprobe"), runsOf(place.bin, "ffmpeg")]).toEqual([[], []])
})
