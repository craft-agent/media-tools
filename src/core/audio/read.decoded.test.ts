import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { put, putBytes } from "../file/file.testing"
import { makePlace, runsOf, type Place } from "../programs/programs.testing"
import { wavFixture } from "../samples/samples.testing"
import {
  fakeFfmpeg,
  fakeProbe,
  putFlac,
  putWav,
  read,
  refusal,
  soundSection,
  videoSection,
  writes,
} from "./read.testing"
import { DECODER_NOTE, type AudioReadOutput } from "./schemas"

let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => place.remove())

/** A square wave of ±0.5 of as many samples. */
const square = (samples: number) => Array.from({ length: samples }, (_, at) => (at % 2 === 0 ? 0.5 : -0.5))

/** The programs a result names where both ran. */
const PROGRAMS_RUN: AudioReadOutput["programs"] = [
  { name: "ffprobe", version: "9.1" },
  { name: "ffmpeg", version: "9.1" },
]

/** Puts fakes into a place: ffprobe prints these streams, and ffmpeg writes this sound. */
function fakes(streams: Record<string, unknown>[], samples: number[], channels = 1, rate = 8000): void {
  fakeProbe(place, streams)
  fakeFfmpeg(place, writes(place, samples, { rate, channels }))
}

/** The runs of ffmpeg on a file. */
const decodings = () => runsOf(place.bin, "ffmpeg").filter((run) => run.includes("/dev/fd/"))

describe("a sound ffmpeg decodes", () => {
  test("of a FLAC says it lost nothing, and stores whole numbers of the bits ffprobe gives", async () => {
    fakes([soundSection(0)], square(800))
    const result = await read(place, { path: putFlac(place) })
    expect(result.stream).toEqual({
      index: 0,
      codec: "flac",
      sample_rate: 8000,
      channels: 1,
      channel_layout: "mono",
      decoded_by: "ffmpeg",
      stored: "whole",
      bits: 16,
      lossy: false,
    })
    expect(result.full_scale).toMatchObject({ rule: "whole", bits: 16 })
    expect(result.programs).toEqual(PROGRAMS_RUN)
    expect(result.note).toBe(DECODER_NOTE)
    expect([result.failed, result.not_run.map((one) => one.what)]).toEqual([[], ["loudness", "loudness_range"]])
  })

  test("of an MP3 says it is that build's reading, with full scale by magnitude", async () => {
    const codec = { codec_name: "mp3", bits_per_raw_sample: undefined }
    fakes([soundSection(0, codec)], [1.25, -0.5, -1])
    const result = await read(place, { path: put(place, "tone.mp3") })
    expect(result.kind).toBe("mp3")
    expect(result.stream).toMatchObject({ codec: "mp3", lossy: true, decoded_by: "ffmpeg" })
    expect(result.stream?.stored).toBeUndefined()
    expect(result.full_scale).toMatchObject({ rule: "magnitude", samples: 2, runs: 2 })
    expect(result.programs).toEqual(PROGRAMS_RUN)
  })

  test("of whole numbers whose bits ffprobe does not give lost nothing, with full scale by magnitude", async () => {
    fakes([soundSection(0, { codec_name: "pcm_s16le", bits_per_raw_sample: undefined })], [-1, 32_767 / 32_768])
    const result = await read(place, { path: put(place, "clip.mov") })
    expect(result.stream).toMatchObject({ codec: "pcm_s16le", lossy: false })
    expect([result.stream?.stored, result.stream?.bits]).toEqual([undefined, undefined])
    expect(result.full_scale).toMatchObject({ rule: "magnitude", samples: 1 })
  })

  test("of a codec the package knows neither of says nothing of loss", async () => {
    fakes([soundSection(0, { codec_name: "amr_nb", bits_per_raw_sample: "24" })], [-1, 0.5])
    const result = await read(place, { path: put(place, "clip.mp4") })
    expect(result.stream).toEqual({
      index: 0,
      codec: "amr_nb",
      sample_rate: 8000,
      channels: 1,
      channel_layout: "mono",
      decoded_by: "ffmpeg",
    })
    expect(result.full_scale).toMatchObject({ rule: "magnitude", samples: 1 })
  })

  test("is read from a WAV of a coding the package does not read, as what ffprobe names its codec", async () => {
    // A WAV of A-law, which the fake names by a codec its build decodes: one that loses information.
    fakes([soundSection(0, { codec_name: "mp3", bits_per_raw_sample: undefined })], [1, -0.5])
    const result = await read(place, { path: putBytes(place, "alaw.wav", wavFixture("alaw.wav")) })
    expect([result.kind, result.stream?.decoded_by, result.stream?.lossy]).toEqual(["wav", "ffmpeg", true])
    expect([result.stream?.stored, result.full_scale?.rule, result.full_scale?.samples]).toEqual([
      undefined,
      "magnitude",
      1,
    ])
    expect(result.programs).toEqual(PROGRAMS_RUN)
  })

  test("gives the numbers the package gives of the same samples as a WAV", async () => {
    // Four seconds of two channels: a tone that grows, a run at full scale and two silences.
    const samples = Array.from({ length: 64_000 }, (_, at) => {
      const frame = Math.floor(at / 2)
      if (frame < 100 || (frame >= 9000 && frame < 10_000)) return 0
      if (frame >= 20_000 && frame < 20_010) return -1
      const loud = frame < 16_000 ? 4000 : 9000
      return (((frame * (at % 2 === 0 ? 37 : 53)) % (2 * loud)) - loud) / 32_768
    })
    const args = { min_silence: 0.05, silence_under: -60, target_loudness: -20, max_true_peak: -1 }
    const own = await read(place, { path: putWav(place, samples, { channels: 2 }), ...args })
    fakes([soundSection(0, { channels: 2, channel_layout: "stereo" })], samples, 2)
    const decoded = await read(place, { path: putFlac(place), ...args })
    const numbers = [
      "samples",
      "peak",
      "true_peak",
      "rms",
      "loudness",
      "loudness_range",
      "channels",
      "full_scale",
      "silence",
      "thresholds",
      "not_run",
    ] as const
    for (const name of numbers) expect([name, decoded[name]]).toEqual([name, own[name]])
    expect(own.loudness_range?.range).toBeDefined()
    expect(own.silence?.inside?.count).toBeGreaterThan(0)
    expect(own.full_scale?.runs).toBeGreaterThan(0)
  })

  test("is measured in the window the call asks for", async () => {
    fakes([soundSection(0)], square(800))
    const result = await read(place, { path: putFlac(place), start: 0.05, end: 1 })
    expect(result.samples).toEqual({ decoded: 800, start: 400, measured: 400, seconds: 0.05, end_cut: true })
  })

  test("refuses a window that holds no sample at the rate the decoding gives", async () => {
    fakes([soundSection(0)], square(800))
    expect(await refusal(place, { path: putFlac(place), end: 0.00001 })).toMatchObject({
      code: "invalid_argument",
      message: "The window holds no sample: at 8,000 samples a second it starts at sample 0 and ends before sample 0.",
    })
  })
})

describe("the sound stream of a file", () => {
  test.each([undefined, 1])("is found beside the video of a video file, with the stream %p", async (stream) => {
    fakes([videoSection(0), soundSection(1)], square(8))
    const result = await read(place, { path: put(place, "clip.mp4"), stream })
    expect([result.kind, result.stream?.index]).toEqual(["mp4", 1])
    expect(decodings()).toEqual([expect.stringContaining(" -map 0:1 ")])
  })

  test("is named where two are there, and each is measured by its index", async () => {
    fakes([videoSection(0), soundSection(1), soundSection(2)], square(8))
    const path = put(place, "clip.mp4")
    expect(await refusal(place, { path })).toMatchObject({
      code: "invalid_argument",
      message: "The file holds 2 sound streams, at 1 and 2, and the call names none: `stream` says which to measure.",
      details: { streams: [1, 2] },
    })
    expect(decodings()).toEqual([])
    for (const stream of [1, 2]) expect((await read(place, { path, stream })).stream?.index).toBe(stream)
    expect(decodings().map((run) => run.match(/-map (\S+)/)![1])).toEqual(["0:1", "0:2"])
  })

  test("is no video stream", async () => {
    fakes([videoSection(0), soundSection(1)], square(8))
    expect(await refusal(place, { path: put(place, "clip.mp4"), stream: 0 })).toMatchObject({
      code: "invalid_argument",
      message: "Stream 0 of the file is no sound stream: its one sound stream is at 1.",
    })
    expect(decodings()).toEqual([])
  })

  test("is refused where the file holds none", async () => {
    fakes([videoSection(0)], square(8))
    expect(await refusal(place, { path: put(place, "clip.mp4") })).toMatchObject({
      code: "invalid_argument",
      message: "The file holds no sound stream.",
    })
  })
})

describe("the channels of a decoded sound", () => {
  test("are those that decoded, where the header gives others", async () => {
    fakes([soundSection(0, { channels: 2, channel_layout: "stereo", sample_rate: "4000" })], square(60), 6)
    const result = await read(place, { path: putFlac(place) })
    expect(result.stream).toMatchObject({ channels: 6, sample_rate: 8000, header: { sample_rate: 4000, channels: 2 } })
    expect(result.stream?.channel_layout).toBeUndefined()
    expect(result.not_run.map((one) => one.reason)).toEqual(["unknown_layout", "unknown_layout"])
    expect(result.channels).toHaveLength(6)
  })

  test("say of the header only what differs", async () => {
    fakes([soundSection(0, { sample_rate: "4000" })], square(8))
    expect((await read(place, { path: putFlac(place) })).stream?.header).toEqual({ sample_rate: 4000 })
  })

  test("are weighed by the layout ffprobe names", async () => {
    fakes([soundSection(0, { channels: 6, channel_layout: "5.1(side)" })], square(60), 6)
    const result = await read(place, { path: putFlac(place) })
    expect(result.stream?.channel_layout).toBe("5.1(side)")
    expect(result.loudness?.weights).toEqual([1, 1, 1, 0, 1.41, 1.41])
  })

  test.each([
    [6, "hexadecagonal", "The stream has 6 channels and names no layout the package knows, so which of them"],
    // Two channels that are named, and not as the package can read: one of them may be weighed otherwise.
    [2, "2 channels (FC+LFE)", "The stream has 2 channels and names no layout the package knows, so which of them"],
    [1, "1 channels (LFE)", "The stream has 1 channel and names no layout the package knows, so whether it is"],
  ])("are not told apart by a layout the package does not know: %p, %s", async (channels, word, said) => {
    fakes([soundSection(0, { channels, channel_layout: word })], square(channels * 10), channels)
    const result = await read(place, { path: putFlac(place) })
    expect(result.stream?.channel_layout).toBeUndefined()
    expect(result.loudness?.weights).toBeUndefined()
    expect(result.not_run.map((one) => one.reason)).toEqual(["unknown_layout", "unknown_layout"])
    expect(result.not_run[0]!.detail).toStartWith(said)
  })

  // The word the header gives is of other channels than decoded, which then name no layout.
  test.each([
    [1, "mono", 2, [1, 1]],
    [2, "stereo", 1, [1]],
    [6, "5.1", 2, [1, 1]],
  ])("are weighed as with no layout where the header's %p (%s) are not the %p decoded", async (...row) => {
    const [channels, word, decoded, weights] = row
    fakes([soundSection(0, { channels, channel_layout: word })], square(decoded * 10), decoded)
    const result = await read(place, { path: putFlac(place) })
    expect(result.stream).toMatchObject({ channels: decoded, header: { channels } })
    expect(result.stream?.channel_layout).toBeUndefined()
    expect(result.loudness?.weights).toEqual(weights)
    expect(result.not_run.map((one) => one.reason)).toEqual(["too_short", "too_short"])
  })

  test("are weighed by a layout that has the channels decoded, whatever count the header gives beside it", async () => {
    fakes([soundSection(0, { channels: 2, channel_layout: "5.1" })], square(60), 6)
    const result = await read(place, { path: putFlac(place) })
    expect(result.stream).toMatchObject({ channels: 6, channel_layout: "5.1", header: { channels: 2 } })
    expect(result.loudness?.weights).toEqual([1, 1, 1, 0, 1.41, 1.41])
  })

  test.each([
    [1, [1]],
    [2, [1, 1]],
    [3, undefined],
  ])("are weighed by 1 each with no layout, for %p channels", async (channels, weights) => {
    fakes([soundSection(0, { channels, channel_layout: undefined })], square(channels * 8), channels)
    expect((await read(place, { path: putFlac(place) })).loudness?.weights).toEqual(weights)
  })
})

test("what the programs say of the file is carried, ffprobe's first", async () => {
  fakeProbe(place, `echo "a word of ffprobe" >&2; echo '${JSON.stringify({ streams: [soundSection(0)] })}'`)
  fakeFfmpeg(place, `${writes(place, square(8), { rate: 8000, channels: 1 })}; echo "[x @ 0x12] of ffmpeg" >&2`)
  expect((await read(place, { path: putFlac(place) })).reported).toEqual(["a word of ffprobe", "[x @ 0x*] of ffmpeg"])
})
