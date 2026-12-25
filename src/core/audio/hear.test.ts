import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { ToolError } from "../errors"
import { putBytes } from "../file/file.testing"
import { sourceOf, sourceOfBytes } from "../file/source"
import { openJudged } from "../judged"
import { createPrograms } from "../programs/call"
import { contextOf, makePlace, type Place } from "../programs/programs.testing"
import { startTimeLimit } from "../result"
import { collector, floatBytes, keptSamples, wavFixture } from "../samples/samples.testing"
import { readWavHeader, type WavHeader } from "../samples/wav"
import { hearSound, toldOfWav, type Taker, type Told } from "./hear"
import { fakeFfmpeg, fakeProbe, putFlac, read, soundSection, writes } from "./read.testing"
import type { AudioKind } from "./schemas"

/** The place a test runs in. */
let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => place.remove())

/** A header of whole numbers of 16 bits, as the package reads one of a WAV. */
function header(channels: number, mask?: number): WavHeader {
  const store = { numbers: "whole", bits: 16 } as const
  const named = mask === undefined ? {} : { mask }
  return { rate: 8000, channels, store, containerBits: 16, ...named, dataStart: 44, frames: 10 }
}

/** What every header built here tells, beside its channels. */
const TOLD = { rate: 8000, store: { numbers: "whole", bits: 16 }, frames: 10 } as const

/** Reads the sound of a file of a kind, opened as the measure opens one. */
async function hear<Taking extends Taker>(path: string, kind: AudioKind, start: (told: Told) => Taking) {
  const ctx = contextOf(place)
  const time = startTimeLimit(60_000)
  try {
    const file = await openJudged(path, ctx)
    try {
      const programs = createPrograms({ ...ctx, signal: time.signal })
      return await hearSound({ file, source: sourceOf(file), kind }, { time, programs }, start)
    } finally {
      await file.close()
    }
  } finally {
    time.end()
  }
}

/** A `start` that keeps what each of its calls was told, and hands the samples to one collector. */
function starter() {
  const calls: Told[] = []
  const taker = collector()
  const start = (told: Told) => {
    calls.push(told)
    return taker
  }
  return { calls, taker, start }
}

describe("what a WAV's header tells", () => {
  test("of a mask of the channels names them, weighs them and names their layout", () => {
    expect(toldOfWav(header(2, 0x3))).toStrictEqual({
      told: { ...TOLD, channels: 2, names: ["FL", "FR"], weights: [1, 1] },
      stream: {
        index: 0,
        sample_rate: 8000,
        channels: 2,
        channel_layout: "stereo",
        decoded_by: "package",
        stored: "whole",
        bits: 16,
      },
    })
  })

  test("of two channels and no mask names none, and weighs each by 1", () => {
    expect(toldOfWav(header(2)).told).toStrictEqual({ ...TOLD, channels: 2, weights: [1, 1] })
  })

  test("of six channels and no mask names none, and weighs none", () => {
    expect(toldOfWav(header(6)).told).toStrictEqual({ ...TOLD, channels: 6 })
  })

  test("of a mask of 5.1 weighs no low frequencies, and the surrounds by more", () => {
    expect(toldOfWav(header(6, 0x3f)).told).toStrictEqual({
      ...TOLD,
      channels: 6,
      names: ["FL", "FR", "FC", "LFE", "BL", "BR"],
      weights: [1, 1, 1, 0, 1.41, 1.41],
    })
  })
})

describe("a sound that is read", () => {
  test("from a WAV hands every sample in order to the taker made once", async () => {
    const bytes = wavFixture("six.wav")
    const path = putBytes(place, "six.wav", bytes)
    const { frames, channels } = (await readWavHeader(sourceOfBytes(bytes))) as WavHeader
    const { calls, taker, start } = starter()
    const heard = await hear(path, "wav", start)
    expect(calls.map((told) => told.frames)).toEqual([frames])
    expect(taker.samples()).toHaveLength(frames * channels)
    expect(floatBytes(taker.samples())).toEqual(keptSamples("six.wav"))
    expect(heard).toEqual({ stream: (await read(place, { path })).stream!, taker, reported: [] })
  })

  test("by a decoder is told no frames before its samples", async () => {
    fakeProbe(place, [soundSection(0)])
    fakeFfmpeg(place, writes(place, [0.5, -0.5], { rate: 8000, channels: 1 }))
    const { calls, taker, start } = starter()
    const heard = await hear(putFlac(place), "flac", start)
    expect(calls).toStrictEqual([
      { rate: 8000, channels: 1, store: { numbers: "whole", bits: 16 }, names: ["FC"], weights: [1] },
    ])
    expect(taker.samples()).toEqual([0.5, -0.5])
    expect(heard.stream?.decoded_by).toBe("ffmpeg")
  })

  test("without its program is not run, and no taker is made", async () => {
    const { calls, start } = starter()
    const heard = await hear(putFlac(place), "flac", start)
    expect(heard).toMatchObject({
      failed: [],
      notRun: [{ what: "samples", reason: "program_missing", program: "ffprobe" }],
    })
    expect([heard.stream, calls]).toEqual([undefined, []])
  })
})

describe("what `start` throws", () => {
  const refused = new ToolError("invalid_argument", "The sound is not one that is taken.")
  const refuse = (): Taker => {
    throw refused
  }

  test("is thrown as it is for a WAV the package reads", async () => {
    const path = putBytes(place, "six.wav", wavFixture("six.wav"))
    expect(await hear(path, "wav", refuse).catch((error: unknown) => error)).toBe(refused)
  })

  test("is thrown as it is for a sound ffmpeg decodes", async () => {
    fakeProbe(place)
    fakeFfmpeg(place, writes(place, [0.5], { rate: 8000, channels: 1 }))
    expect(await hear(putFlac(place), "flac", refuse).catch((error: unknown) => error)).toBe(refused)
  })
})
