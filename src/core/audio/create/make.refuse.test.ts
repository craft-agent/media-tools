import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { putBytes } from "../../file/file.testing"
import { PNG_START } from "../../file/picture/picture.testing"
import { fakeFfmpeg, fakeProbe, putFlac, putWav, soundSection, writes } from "../read.testing"
import { create, folders, makeCreatePlace, refusal, samplesAt, type CreatePlace } from "./create.testing"
import { createAudio } from "./make"
import type { AudioCreateInput } from "./schemas"

/** The place a test runs in. */
let place: CreatePlace

beforeEach(() => {
  place = makeCreatePlace()
})

afterEach(() => place.remove())

/** Puts a sound of these samples as a WAV of floating point, and gives its path. */
const put = (samples: number[]) => putWav(place, samples, { floating: true })

describe("a call that cannot be executed", () => {
  test.each<[said: string, args: Record<string, unknown>, message: string]>([
    ["an operation", { operations: [{ op: "range", start: 0 }] }, "Operation 1 (range) needs `unit`."],
    ["no store", { stored: undefined }, "A WAV needs `stored`"],
    ["bits of floating point", { bits: 16 }, "A WAV of floating point takes no `bits`"],
  ])("is refused before anything is opened (%s)", async (_, args, message) => {
    const error = await refusal(place, { path: "none.wav", ...args })
    expect(error).toMatchObject({ code: "invalid_argument" })
    expect((error as Error).message).toStartWith(message)
  })
})

describe("a sound that is refused", () => {
  test("is one that holds no sample", async () => {
    expect(await refusal(place, { path: put([]) })).toMatchObject({
      code: "invalid_argument",
      message: "The sound holds no sample, so there is nothing to write.",
    })
    expect(folders(place)).toEqual([])
  })

  test("is one with a sample past full scale for whole numbers, which floating point writes", async () => {
    const samples = [0, 1.5, -2, 0.5]
    const path = put(samples)
    expect(await refusal(place, { path, stored: "whole", bits: 16 })).toMatchObject({
      code: "invalid_argument",
      message:
        "The sound has 2 samples past full scale, with a sample peak of 6.03 dBFS, which whole numbers of 16 bits would cut off. A gain brings it under full scale, and floating point holds it as it is.",
      details: { samples_past_full_scale: 2, sample_peak_dbfs: 6.03 },
    })
    expect(folders(place)).toEqual([])
    const result = await create(place, { path })
    expect(await samplesAt(result.files[0]!.path)).toEqual(samples)
  })

  test("is one an operation refuses, with its place and name", async () => {
    const fade = { op: "fade", direction: "in", unit: "samples", length: 10, curve: "linear" }
    expect(await refusal(place, { path: put([0, 0, 0, 0]), operations: [fade] })).toMatchObject({
      code: "invalid_argument",
      message: "Operation 1 (fade): The fade takes 10 samples and the sound has 4.",
      details: { operation: 1 },
    })
    expect(folders(place)).toEqual([])
  })
})

/** A sound that cannot be opened as one: the path a call asks for, and what its refusal says of it. */
const UNOPENED: [said: string, path: () => string, code: string, message: string][] = [
  ["a URL", () => "https://example.com/sound.wav", "invalid_argument", "A file is named by a path, never a URL."],
  ["a file that is not there", () => "none.wav", "not_found", "No file is at the path."],
  [
    "a file that holds no sound",
    () => putBytes(place, "picture.wav", PNG_START),
    "invalid_argument",
    "The file is PNG, and a sound is written from WAV, FLAC, MP3, AAC in ADTS, Ogg, MP4, QuickTime, Matroska or WebM alone.",
  ],
]

describe("a sound that cannot be opened, where no gate runs first", () => {
  /** What a direct call of the whole fails with. */
  const failed = (args: Pick<AudioCreateInput, "path" | "operations">) =>
    createAudio({ format: "wav", stored: "floating", ...args }, place.ctx()).catch((error: unknown) => error)

  test.each(UNOPENED)("is said bare for the call's own sound: %s", async (_, path, code, message) => {
    expect(await failed({ path: path() })).toMatchObject({ code, message })
    expect(folders(place)).toEqual([])
  })

  test.each(UNOPENED)("says which operation joins it: %s", async (_, path, code, message) => {
    const operations = [{ op: "reverse" as const }, { op: "append" as const, path: path() }]
    expect(await failed({ path: put([0.5]), operations })).toMatchObject({
      code,
      message: `Operation 2 (append): ${message}`,
      details: { operation: 2 },
    })
    expect(folders(place)).toEqual([])
  })
})

describe("a file of two sound streams", () => {
  beforeEach(() => {
    fakeProbe(place, [soundSection(0), soundSection(1)])
    fakeFfmpeg(place, writes(place, [0.5, -0.5], { rate: 8000, channels: 1 }))
  })

  test("is refused with no `stream`", async () => {
    const error = await refusal(place, { path: putFlac(place) })
    expect(error).toMatchObject({ code: "invalid_argument", details: { streams: [0, 1] } })
    expect((error as Error).message).toEndWith("and the call names none: `stream` says which.")
    expect(folders(place)).toEqual([])
  })

  test("that is appended is refused with the operation's place and name", async () => {
    const operations = [{ op: "append", path: putFlac(place) }]
    const error = await refusal(place, { path: put([0.5]), operations })
    expect(error).toMatchObject({ code: "invalid_argument", details: { operation: 1 } })
    expect((error as Error).message).toStartWith("Operation 1 (append): The file holds 2 sound streams")
    expect(folders(place)).toEqual([])
  })

  test("gives the stream the call names, of its own sound and of an appended one", async () => {
    const path = putFlac(place)
    const result = await create(place, { path, stream: 1, operations: [{ op: "append", path, stream: 0 }] })
    expect(result.sources.map(({ stream }) => stream.index)).toEqual([1, 0])
  })
})
