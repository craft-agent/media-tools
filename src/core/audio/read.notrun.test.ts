import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { isAbortError } from "../errors"
import { untilStarted } from "../file/file.testing"
import { contextOf, makePlace, runsOf, type Place } from "../programs/programs.testing"
import { measureAudio } from "./measure"
import { fakeFfmpeg, fakeProbe, putFixture, putFlac, putWav, read, soundSection, writes } from "./read.testing"
import { NO_SAMPLES_NOTE, type AudioReadOutput } from "./schemas"

let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => place.remove())

/** A sound of one channel that takes many pieces to read, and much longer than a millisecond to measure. */
const long = () => putWav(place, new Array(3_000_000).fill(0.5))

/** The parts of a result that only the samples give. */
function measuresIn(result: AudioReadOutput): unknown[] {
  const { stream, samples, peak, true_peak, rms, loudness, loudness_range, channels, full_scale, silence } = result
  const parts = [stream, samples, peak, true_peak, rms, loudness, loudness_range, channels, full_scale, silence]
  return parts.filter((part) => part !== undefined)
}

describe("a sound whose samples are not read", () => {
  test("without ffprobe lists the samples as not run, with no measure", async () => {
    const result = await read(place, { path: putFlac(place) })
    expect(result).toEqual({
      report_version: 1,
      method: "measure",
      path: result.path,
      kind: "flac",
      size_bytes: 42,
      reported: [],
      programs: [],
      failed: [],
      not_run: [
        {
          what: "samples",
          reason: "program_missing",
          program: "ffprobe",
          detail:
            "ffprobe is in no directory of PATH that is searched. A person installs it, or names it with the ffprobe_path setting.",
        },
      ],
      note: NO_SAMPLES_NOTE,
    })
  })

  test("without ffmpeg names ffmpeg, and the ffprobe that ran", async () => {
    fakeProbe(place)
    const result = await read(place, { path: putFlac(place) })
    expect(result.not_run).toMatchObject([{ what: "samples", reason: "program_missing", program: "ffmpeg" }])
    expect(result.programs).toEqual([{ name: "ffprobe", version: "9.1" }])
    expect([measuresIn(result), result.note]).toEqual([[], NO_SAMPLES_NOTE])
  })

  test("by a build that lacks the decoder names it", async () => {
    fakeProbe(place, [soundSection(0, { codec_name: "cook" })])
    fakeFfmpeg(place, "exit 1")
    const result = await read(place, { path: putFlac(place) })
    expect(result.not_run).toEqual([
      {
        what: "samples",
        reason: "build_lacks",
        program: "ffmpeg",
        lacks: ["decoder for codec cook"],
        detail: "This build of ffmpeg (9.1) lacks decoder for codec cook.",
      },
    ])
    expect(measuresIn(result)).toEqual([])
  })

  test("by an ffmpeg that fails lists the failure, with what it said", async () => {
    fakeProbe(place)
    fakeFfmpeg(place, `${writes(place, [0.5], { rate: 8000, channels: 1 })}; echo "a word" >&2; exit 1`)
    const result = await read(place, { path: putFlac(place) })
    expect(result.failed).toEqual([
      { what: "samples", reason: "program_failed", program: "ffmpeg", detail: "ffmpeg ended with exit 1." },
    ])
    expect([result.reported, result.not_run, measuresIn(result), result.note]).toEqual([
      ["a word"],
      [],
      [],
      NO_SAMPLES_NOTE,
    ])
  })

  test("by an ffmpeg that writes no header says its output cannot be read", async () => {
    fakeProbe(place)
    fakeFfmpeg(place, "exit 0")
    const result = await read(place, { path: putFlac(place) })
    expect(result.failed).toMatchObject([{ what: "samples", reason: "unreadable_output", program: "ffmpeg" }])
  })

  test("by an ffprobe that fails lists the failure, and runs no ffmpeg", async () => {
    fakeProbe(place, `echo "a word" >&2; exit 1`)
    fakeFfmpeg(place, "exit 0")
    const result = await read(place, { path: putFlac(place) })
    expect(result.failed).toEqual([
      { what: "samples", reason: "program_failed", program: "ffprobe", detail: "ffprobe ended with exit 1." },
    ])
    expect([result.reported, runsOf(place.bin, "ffmpeg")]).toEqual([["a word"], []])
  })

  test("by an ffprobe that numbers the streams in no order says so", async () => {
    fakeProbe(place, [soundSection(3)])
    const result = await read(place, { path: putFlac(place) })
    expect(result.failed).toEqual([
      {
        what: "samples",
        reason: "unreadable_output",
        program: "ffprobe",
        detail: "ffprobe numbered the streams of the file in no order that names one.",
      },
    ])
  })
})

describe("the call's time", () => {
  const args = (path: string) => ({ method: "measure", path }) as const

  test("that passes in ffmpeg gives no measure", async () => {
    fakeProbe(place)
    fakeFfmpeg(place, `${writes(place, [0.5], { rate: 8000, channels: 1 })}; /bin/sleep 30`)
    const result = await measureAudio(args(putFlac(place)), contextOf(place), 1500)
    expect(result.not_run).toEqual([
      {
        what: "samples",
        reason: "time_limit",
        program: "ffmpeg",
        detail: "The call's time of 2 seconds passed before ffmpeg had decoded the sound to its end.",
      },
    ])
    expect(measuresIn(result)).toEqual([])
  })

  test("that passes while the package reads a WAV gives no measure", async () => {
    const result = await measureAudio({ ...args(long()), max_true_peak: -1 }, contextOf(place), 1)
    expect(result.not_run).toEqual([
      {
        what: "samples",
        reason: "time_limit",
        detail: "The call's time of 1 seconds passed before the samples were read to their end.",
      },
    ])
    expect([measuresIn(result), result.programs, result.note]).toEqual([[], [], NO_SAMPLES_NOTE])
    expect(result.thresholds).toEqual([
      { name: "max_true_peak", given: -1, absent: { measured: "The samples were not read." } },
    ])
  })
})

describe("a call that was cancelled", () => {
  test("throws before a WAV is read", async () => {
    const ctx = { ...contextOf(place), signal: AbortSignal.abort() }
    const refused = await read(place, { path: putWav(place, [0.5]) }, ctx).catch((error: unknown) => error)
    expect(isAbortError(refused)).toBe(true)
  })

  test("throws while the package reads a WAV", async () => {
    const call = new AbortController()
    const path = long()
    const reading = read(place, { path }, { ...contextOf(place), signal: call.signal }).catch((error: unknown) => error)
    setTimeout(() => call.abort(), 5)
    expect(isAbortError(await reading)).toBe(true)
  })

  test("throws once ffmpeg runs", async () => {
    fakeProbe(place)
    fakeFfmpeg(place, "/bin/sleep 30")
    const call = new AbortController()
    const path = putFlac(place)
    const reading = read(place, { path }, { ...contextOf(place), signal: call.signal }).catch((error: unknown) => error)
    await untilStarted(place, "ffmpeg")
    call.abort()
    expect(isAbortError(await reading)).toBe(true)
  })
})

describe("with no program at all", () => {
  test("a WAV is measured, all of it", async () => {
    const path = putFixture(place, "surround.wav")
    const kept = JSON.parse(readFileSync(new URL("./fixtures/expected/surround.json", import.meta.url), "utf8"))
    const { path: _path, note: _note, ...result } = await read(place, { path })
    expect(result).toEqual(kept.result)
  })
})
