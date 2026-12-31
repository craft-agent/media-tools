import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { putWav } from "../read.testing"
import { faded } from "../edit/fade"
import { gained } from "../edit/gain"
import { matrixed } from "../edit/matrices"
import { appended, padded, ranged, reversed } from "../edit/moves"
import { rated } from "../edit/resample"
import type { Sound } from "../edit/sound"
import type { ChannelName } from "../layouts"
import { create, makeCreatePlace, refusal, samplesAt, type CreatePlace } from "./create.testing"

/** The place a test runs in, with no program on its `PATH`. */
let place: CreatePlace

beforeEach(() => {
  place = makeCreatePlace()
})

afterEach(() => place.remove())

/** Samples 32-bit floating point holds exactly, a tenth of a second of them at 8,000 a second. */
const SAMPLES = Array.from({ length: 800 }, (_, index) => (index - 400) / 1024)

/** The sound of {@link SAMPLES}, of which each operation gets one of its own. */
const source = (): Sound => ({ rate: 8000, channels: 1, samples: Float64Array.from(SAMPLES) })

/** The sound a second file holds, which an `append` joins. */
const NEXT = [0.5, -0.5, 0.25, -0.25]

/** The sound of {@link NEXT}. */
const next = (): Sound => ({ rate: 8000, channels: 1, samples: Float64Array.from(NEXT) })

/** The samples of a sound as a WAV of floating point holds them. */
const held = (sound: Sound) => Array.from(sound.samples, Math.fround)

/** Writes {@link SAMPLES} as a WAV of floating point into the working directory, and gives its path. */
const putSource = () => putWav(place, SAMPLES, { floating: true })

describe("an operation through the tool", () => {
  test.each<[said: string, operation: object, expected: (sound: Sound) => Sound]>([
    [
      "range in samples",
      { op: "range", unit: "samples", start: 100, end: 300 },
      (sound) => ranged(sound, { start: 100, end: 300 }),
    ],
    [
      "range in seconds",
      { op: "range", unit: "seconds", start: 0.0125, end: 0.0375 },
      (sound) => ranged(sound, { start: 100, end: 300 }),
    ],
    [
      "pad in samples",
      { op: "pad", unit: "samples", before: 8, after: 16 },
      (sound) => padded(sound, { before: 8, after: 16 }),
    ],
    [
      "pad in seconds",
      { op: "pad", unit: "seconds", before: 0.001, after: 0.002 },
      (sound) => padded(sound, { before: 8, after: 16 }),
    ],
    [
      "fade in samples",
      { op: "fade", direction: "in", unit: "samples", length: 80, curve: "linear" },
      (sound) => faded(sound, { direction: "in", frames: 80, curve: "linear" }),
    ],
    [
      "fade in seconds",
      { op: "fade", direction: "out", unit: "seconds", length: 0.01, curve: "quarter_sine" },
      (sound) => faded(sound, { direction: "out", frames: 80, curve: "quarter_sine" }),
    ],
    ["gain", { op: "gain", decibels: -6 }, (sound) => gained(sound, -6)],
    ["reverse", { op: "reverse" }, (sound) => reversed(sound)],
    ["channels", { op: "channels", matrix: "copy" }, (sound) => matrixed(sound, "copy")],
    [
      "append with a gap in samples",
      { op: "append", path: "next.wav", gap: 4, unit: "samples" },
      (sound) => appended(sound, next(), 4),
    ],
    [
      "append with a gap in seconds",
      { op: "append", path: "next.wav", gap: 0.001, unit: "seconds" },
      (sound) => appended(sound, next(), 8),
    ],
  ])("writes what the operation of a sound gives (%s)", async (_, operation, expected) => {
    putWav(place, NEXT, { floating: true }, "next.wav")
    const result = await create(place, { path: putSource(), operations: [operation] })
    expect(await samplesAt(result.files[0]!.path)).toEqual(held(expected(source())))
  })

  test("runs two operations in the order given, which another order makes another file of", async () => {
    const path = putSource()
    const range = { op: "range", unit: "samples", end: 100 }
    const reverse = { op: "reverse" }
    const first = await create(place, { path, operations: [reverse, range] })
    const second = await create(place, { path, operations: [range, reverse] })
    expect(await samplesAt(first.files[0]!.path)).toEqual(held(ranged(reversed(source()), { start: 0, end: 100 })))
    expect(await samplesAt(second.files[0]!.path)).toEqual(held(reversed(ranged(source(), { start: 0, end: 100 }))))
    expect(first.files[0]!.sha256).not.toBe(second.files[0]!.sha256)
  })

  test.each([
    [0.00031, 2],
    [0.00032, 3],
  ])("takes a time of %d seconds for sample %d, the nearest", async (start, sample) => {
    const result = await create(place, { path: putSource(), operations: [{ op: "range", unit: "seconds", start }] })
    expect(result.operations[0]).toMatchObject({ start_sample: sample, samples: 800 - sample })
  })

  test("cuts an end past the last sample to it, and says so", async () => {
    const operations = [{ op: "range", unit: "seconds", end: 1 }]
    const result = await create(place, { path: putSource(), operations })
    expect(result.operations[0]).toMatchObject({ end_sample: 8000, end_cut: true, samples: 800 })
    expect(result.files[0]!.samples.decoded).toBe(800)
  })

  test("ends a range at the second sample, after the one it keeps", async () => {
    const operations = [{ op: "range", unit: "samples", end: 1 }]
    const result = await create(place, { path: putSource(), operations })
    expect(result.operations[0]).toMatchObject({ end_sample: 1, samples: 1 })
    expect(await samplesAt(result.files[0]!.path)).toEqual(SAMPLES.slice(0, 1))
  })

  test("says what length each operation left", async () => {
    const operations = [
      { op: "range", unit: "samples", end: 400 },
      { op: "pad", unit: "samples", after: 8 },
      { op: "reverse" },
    ]
    const result = await create(place, { path: putSource(), operations })
    expect(result.operations.map(({ samples, seconds }) => [samples, seconds])).toEqual([
      [400, 0.05],
      [408, 0.051],
      [408, 0.051],
    ])
  })
})

describe("a resampling through the tool", () => {
  /** Writes {@link SAMPLES} as a WAV of floating point at 48,000 samples a second, and gives its path. */
  const putAt48000 = () => putWav(place, SAMPLES, { floating: true, rate: 48_000 })

  test("writes a sound brought to 44,100 at that rate, with the samples `rated` gives", async () => {
    const operations = [{ op: "rate", sample_rate: 44_100 }]
    const result = await create(place, { path: putAt48000(), operations })
    expect(result.files[0]!.stream.sample_rate).toBe(44_100)
    expect(await samplesAt(result.files[0]!.path)).toEqual(held(await rated({ ...source(), rate: 48_000 }, 44_100)))
    expect(result.operations[0]).toMatchObject({ resampler: "kaiser_sinc_64", samples: 735 })
  })

  test("halves the samples of the file with a pitch of 12", async () => {
    const result = await create(place, { path: putAt48000(), operations: [{ op: "pitch", semitones: 12 }] })
    expect(result.files[0]!.stream.sample_rate).toBe(48_000)
    expect(result.files[0]!.samples.decoded).toBe(400)
  })

  test.each([96.001, -96.001, 96.01])("refuses a pitch of %d before anything is opened", async (semitones) => {
    const operations = [{ op: "pitch", semitones }]
    expect(await refusal(place, { path: "absent.wav", operations })).toMatchObject({ code: "invalid_argument" })
  })

  test("runs a pitch of a part of a semitone down, and says so", async () => {
    const result = await create(place, { path: putAt48000(), operations: [{ op: "pitch", semitones: -3.5 }] })
    expect(result.operations[0]).toMatchObject({ semitones: -3.5 })
  })

  test("runs a rate under 8,000, and says so, with the file at that rate", async () => {
    const result = await create(place, { path: putAt48000(), operations: [{ op: "rate", sample_rate: 4000 }] })
    expect(result.operations[0]).toMatchObject({ sample_rate: 4000 })
    expect(result.files[0]!.stream.sample_rate).toBe(4000)
  })
})

/** The names a WAV of the mask `0x3f` gives its six channels. */
const SURROUND: readonly ChannelName[] = ["FL", "FR", "FC", "LFE", "BL", "BR"]

/** Puts a sound of six channels that are named, and gives its path and its samples. */
function putSurround(): { path: string; samples: number[] } {
  const samples = Array.from({ length: 6 * 64 }, (_, index) => ((index % 37) - 18) / 128)
  return { path: putWav(place, samples, { channels: 6, mask: 0x3f, floating: true }), samples }
}

describe("channels and their names", () => {
  test("are written back where a WAV names them", async () => {
    const { path, samples } = putSurround()
    const result = await create(place, { path })
    expect(result.sources[0]!.stream.channel_layout).toBe("5.1")
    expect(result.files[0]!.stream).toMatchObject({ channels: 6, channel_layout: "5.1" })
    expect(await samplesAt(result.files[0]!.path)).toEqual(samples)
  })

  test("become the two a matrix makes of them, with the level before and after", async () => {
    const { path, samples } = putSurround()
    const result = await create(place, { path, operations: [{ op: "channels", matrix: "bs775_stereo" }] })
    expect(result.operations[0]).toMatchObject({
      channels: 2,
      channel_layout: "stereo",
      rms_before: { level: expect.any(Number) },
      rms_after: { level: expect.any(Number) },
    })
    const sound = { rate: 8000, channels: 6, names: SURROUND, samples: Float64Array.from(samples) }
    expect(await samplesAt(result.files[0]!.path)).toEqual(held(matrixed(sound, "bs775_stereo")))
  })
})
