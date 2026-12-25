import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { Buffer } from "node:buffer"
import { readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { namesIn, sha256 } from "../../output/output.testing"
import { bytesOfContent } from "../../samples/samples.testing"
import { writtenWav, type WrittenStore } from "../../samples/wav/write"
import { invoke } from "../../tool"
import { audioRead } from "../read"
import { putWav } from "../read.testing"
import { create, folders, makeCreatePlace, type CreatePlace } from "./create.testing"
import { FILE_FULL_SCALE, noteOf } from "./schemas"

/** The place a test runs in, with no program on its `PATH`. */
let place: CreatePlace

beforeEach(() => {
  place = makeCreatePlace()
})

afterEach(() => place.remove())

/** Samples a WAV of 16 bits holds exactly, a tenth of a second of them at 8,000 a second. */
const SAMPLES = Array.from({ length: 800 }, (_, index) => (index - 400) / 1024)

describe("a WAV written from a WAV with no program", () => {
  test("is told in a result by every key", async () => {
    const path = putWav(place, SAMPLES)
    const result = await create(place, { path: "built.wav" })
    const bytes = readFileSync(result.files[0]!.path)
    expect(result).toEqual({
      report_version: 1,
      sources: [
        {
          path,
          kind: "wav",
          size_bytes: statSync(path).size,
          stream: { index: 0, sample_rate: 8000, channels: 1, decoded_by: "package", stored: "whole", bits: 16 },
          samples: 800,
          seconds: 0.1,
          reported: [],
        },
      ],
      operations: [],
      folder: join(place.out, "audio", folders(place)[0]!),
      record: join(result.folder, "record.json"),
      record_sha256: sha256(readFileSync(result.record)),
      files: [
        expect.objectContaining({
          name: "audio.wav",
          path: join(result.folder, "audio.wav"),
          size_bytes: bytes.length,
          sha256: sha256(bytes),
          kind: "wav",
        }),
      ],
      programs: [],
      failed: [],
      not_run: [
        expect.objectContaining({ what: "loudness", reason: "too_short" }),
        expect.objectContaining({ what: "loudness_range", reason: "too_short" }),
      ],
      note: noteOf("floating", false, false),
    })
  })

  test.each<[said: string, args: Record<string, unknown>, store: WrittenStore]>([
    ["whole numbers of 16 bits", { stored: "whole", bits: 16 }, { numbers: "whole", bits: 16 }],
    ["whole numbers of 24 bits", { stored: "whole", bits: 24 }, { numbers: "whole", bits: 24 }],
    ["floating point", { stored: "floating" }, { numbers: "floating" }],
  ])("stores %s as the call asked", async (_, args, store) => {
    const path = putWav(place, SAMPLES)
    const result = await create(place, { path, ...args })
    const file = result.files[0]!
    const whole = store.numbers === "whole"
    expect(file.stream).toEqual({
      index: 0,
      sample_rate: 8000,
      channels: 1,
      decoded_by: "package",
      stored: store.numbers,
      ...(store.numbers === "whole" ? { bits: store.bits } : {}),
    })
    expect(file.dither).toBe(whole ? "none" : undefined)
    expect("dither" in file).toBe(whole)
    const sound = { rate: 8000, channels: 1, mask: 0, samples: Float64Array.from(SAMPLES) }
    const given = await bytesOfContent((await writtenWav(sound, store)).content)
    expect(Buffer.from(given).equals(readFileSync(file.path))).toBe(true)
    expect(result.note).toBe(noteOf(store.numbers, false, false))
    expect(folders(place)).toHaveLength(1)
    expect(namesIn(result.folder)).toEqual(["audio.wav", "record.json"])
  })

  test("takes the name the call gives", async () => {
    const path = putWav(place, SAMPLES)
    const result = await create(place, { path, name: "take_2" })
    expect(result.files[0]!.name).toBe("take_2.wav")
  })
})

/** A sound at 48,000 samples a second that grows, with samples at full scale of either sign and a silence. */
const patterned = (frames: number) =>
  Array.from({ length: frames }, (_, at) => {
    if (at >= 100 && at < 110) return 1
    if (at >= 110 && at < 120) return -1
    if (at >= 200 && at < 400) return 0
    const loud = 0.25 + (at / frames) * 0.5
    return (((at * 37) % 200) / 100 - 1) * loud
  })

/** What a result of the read and a file of a write both give of a sound. */
const MEASURED = [
  "stream",
  "samples",
  "peak",
  "true_peak",
  "rms",
  "loudness",
  "loudness_range",
  "channels",
  "full_scale",
  "silence",
] as const

describe("what is given of the written file", () => {
  test.each<[said: string, frames: number, args: Record<string, unknown>, rule: object, missing: string[]]>([
    ["a second of it", 48_000, {}, { rule: "magnitude" }, ["loudness_range"]],
    ["too short for a loudness", 4_800, {}, { rule: "magnitude" }, ["loudness", "loudness_range"]],
    [
      "as whole numbers of 16 bits",
      48_000,
      { stored: "whole", bits: 16 },
      { rule: "whole", bits: 16 },
      ["loudness_range"],
    ],
  ])("is what the audio read measures of it (%s)", async (_, frames, args, rule, missing) => {
    const path = putWav(place, patterned(frames), { rate: 48_000, floating: true })
    const made = await create(place, { path, ...args })
    const file = made.files[0]!
    const measured = await invoke(audioRead, { method: "measure", path: file.path }, place.ctx())
    for (const key of MEASURED) expect(file[key]).toEqual(measured[key] as never)
    expect(made.not_run).toEqual(measured.not_run)
    expect(made.not_run.map(({ what }): string => what)).toEqual(missing)
    expect(file.full_scale).toMatchObject({ ...rule, samples: 20 })
  })

  test("lists the first runs at full scale and counts the rest under `cut`", async () => {
    const everyOther = Array.from({ length: 120 }, (_, at) => (at % 2 === 0 ? 1 : 0))
    const path = putWav(place, everyOther, { floating: true })
    const result = await create(place, { path })
    expect(result.files[0]!.full_scale.list).toHaveLength(50)
    expect(result.files[0]!.full_scale.runs).toBe(60)
    expect(result.cut).toEqual({ [FILE_FULL_SCALE]: 10 })
  })
})
