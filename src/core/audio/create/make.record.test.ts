import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { readFileSync, statSync } from "node:fs"
import { sha256 } from "../../output/output.testing"
import { recordRead } from "../../record/read"
import { invoke } from "../../tool"
import { fakeFfmpeg, fakeProbe, putFlac, putWav, soundSection, writes } from "../read.testing"
import { FIRST, SECOND, create, folders, makeCreatePlace, type CreatePlace } from "./create.testing"

/** The place a test runs in. */
let place: CreatePlace

beforeEach(() => {
  place = makeCreatePlace()
})

afterEach(() => place.remove())

/** Puts a sound of these samples as a WAV of floating point, and gives its path. */
const put = (name: string, samples: number[]) => putWav(place, samples, { floating: true }, name)

/** The record a result names. */
const recordAt = (path: string) => JSON.parse(readFileSync(path, "utf8"))

/** What a record says of a source at a path. */
function sourceAt(name: string, path: string) {
  return { name, size_bytes: statSync(path).size, sha256: sha256(readFileSync(path)) }
}

describe("the record of a call", () => {
  test("states the arguments as executed, the sources, the file and what was not measured, and verifies", async () => {
    const path = put("first.wav", FIRST)
    const next = put("second.wav", SECOND)
    const before = [readFileSync(path), readFileSync(next)]
    const result = await create(place, {
      path: "first.wav",
      stream: 0,
      stored: "whole",
      bits: 16,
      operations: [{ op: "reverse" }, { op: "append", path: "second.wav" }],
    })
    const record = recordAt(result.record)
    const file = result.files[0]!
    expect(record).toMatchObject({
      tool: "media_audio_create",
      sources: [sourceAt("first.wav", path), sourceAt("second.wav", next)],
      files: [{ name: "audio.wav", size_bytes: file.size_bytes, sha256: file.sha256 }],
      programs: [],
      failed: [],
    })
    expect(record.arguments).toStrictEqual({
      path: { source: 0 },
      stream: 0,
      operations: [{ op: "reverse" }, { op: "append", path: { source: 1 }, gap: 0 }],
      format: "wav",
      stored: "whole",
      bits: 16,
      name: "audio",
    })
    expect(Object.keys(record.arguments)).toEqual(["path", "stream", "operations", "format", "stored", "bits", "name"])
    expect(record.not_run).toStrictEqual([
      { what: "loudness", reason: "too_short" },
      { what: "loudness_range", reason: "too_short" },
    ])
    expect([readFileSync(path), readFileSync(next)]).toEqual(before)
    const verified = await invoke(recordRead, { method: "verify", path: result.folder }, place.ctx())
    expect(verified).toMatchObject({ record: { state: "well_formed" }, file_count: 1, match_count: 1 })
  })

  test("holds the measures of the file without its list of runs and without any sentence", async () => {
    const result = await create(place, { path: put("first.wav", [1, 1, -1, 0]), name: "loud" })
    const measures = recordAt(result.record).measures["loud.wav"]
    const file = result.files[0]!
    expect(Object.keys(measures)).toEqual([
      "kind",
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
    ])
    expect(file.full_scale.list).not.toEqual([])
    expect(measures.full_scale).toStrictEqual({ rule: "magnitude", samples: 3, runs: 1 })
    const { absent: _absent, ...loudness } = file.loudness
    expect(measures.loudness).toEqual(loudness)
    expect(measures.peak).toEqual(file.peak)
  })

  test("leaves out why a level is not there, at any depth", async () => {
    const result = await create(place, { path: put("first.wav", [0, 0, 0, 0]) })
    const measures = recordAt(result.record).measures["audio.wav"]
    expect(result.files[0]!.channels[0]!.rms).toHaveProperty("absent")
    expect(JSON.stringify(measures)).not.toContain("absent")
    expect(measures.channels[0].rms).toStrictEqual({})
  })

  test("names a file appended twice as one source", async () => {
    const path = put("first.wav", FIRST)
    const result = await create(place, { path, operations: [{ op: "append", path }] })
    const record = recordAt(result.record)
    expect(record.sources).toEqual([sourceAt("first.wav", path)])
    expect(record.arguments.operations).toStrictEqual([{ op: "append", path: { source: 0 }, gap: 0 }])
    expect(result.sources).toHaveLength(2)
    expect(result.operations[0]!.source).toBe(1)
  })

  test("names the programs that decoded a source", async () => {
    fakeProbe(place, [soundSection(0)])
    fakeFfmpeg(place, writes(place, FIRST, { rate: 8000, channels: 1 }))
    const path = putFlac(place)
    const result = await create(place, { path })
    expect(recordAt(result.record)).toMatchObject({
      sources: [sourceAt("sound.flac", path)],
      programs: [
        { name: "ffprobe", version: "9.1" },
        { name: "ffmpeg", version: "9.1" },
      ],
    })
  })

  test("is of its own folder, and leaves what an earlier call made as it was", async () => {
    const path = put("first.wav", FIRST)
    const first = await create(place, { path, operations: [{ op: "reverse" }] })
    const made = readFileSync(first.files[0]!.path)
    const second = await create(place, { path })
    expect(second.folder).not.toBe(first.folder)
    expect(folders(place)).toHaveLength(2)
    expect(readFileSync(first.files[0]!.path)).toEqual(made)
  })
})
