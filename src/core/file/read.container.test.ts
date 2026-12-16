import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { makePlace, runsOf, type Place } from "../programs/programs.testing"
import { UNTAGGED, UPRIGHT } from "./container/container.testing"
import { GIVES_NONE } from "./container/header"
import { FAKE_VERSION, fakeFfprobe, put } from "./file.testing"
import { RAN_FFPROBE, read } from "./read.testing"
import { CONTAINER_NOTE } from "./schemas"

let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => place.remove())

describe("what probe gives of a video", () => {
  test("is its kind, its size, and what ffprobe read of its container and of each stream", async () => {
    const path = put(place, "clip.mp4")
    fakeFfprobe(place, "clip.mp4")
    expect(await read(place, { path })).toEqual({
      report_version: 1,
      method: "probe",
      path,
      kind: "mp4",
      size_bytes: 4729,
      declared_bytes: 4729,
      container: { duration: { seconds: 1 }, bit_rate: 37_832 },
      stream_count: 2,
      streams: [
        {
          index: 0,
          type: "video",
          codec: "h264",
          ...UPRIGHT,
          pixel_format: "yuv420p",
          nominal_frame_rate: { num: 10, den: 1 },
          average_frame_rate: { num: 10, den: 1 },
          header_frames: 10,
          attached_picture: false,
          duration: { ticks: 10_240, time_base: { num: 1, den: 10_240 }, seconds: 1 },
          absent: { ...UNTAGGED, field_order: GIVES_NONE },
        },
        {
          index: 1,
          type: "audio",
          codec: "aac",
          sample_rate: 44_100,
          channels: 1,
          channel_layout: "mono",
          sample_format: "fltp",
          bit_rate: 32_705,
          duration: { ticks: 22_050, time_base: { num: 1, den: 44_100 }, seconds: 0.5 },
          absent: { bits_per_sample: GIVES_NONE },
        },
      ],
      reported: [],
      programs: RAN_FFPROBE,
      failed: [],
      not_run: [],
      note: CONTAINER_NOTE,
    })
  })

  test("is read by a path relative to the working directory as well", async () => {
    put(place, "clip.mkv")
    fakeFfprobe(place, "clip.mkv")
    const result = await read(place, { path: "clip.mkv" })
    expect(result).toMatchObject({ path: `${place.cwd}/clip.mkv`, kind: "matroska", stream_count: 2 })
  })

  test("is the header's claim, with the length the container declares beside the file's size", async () => {
    const path = put(place, "cut.mp4")
    fakeFfprobe(place, "cut.mp4")
    const result = await read(place, { path })
    expect(result).toMatchObject({ size_bytes: 2172, declared_bytes: 2715, stream_count: 1 })
    expect(result.streams?.[0]).toMatchObject({ header_frames: 30, duration: { seconds: 3 } })
    expect(result.container).toEqual({ duration: { seconds: 3 }, bit_rate: 5792 })
  })

  test("is its size as stored and as shown, and its orientation", async () => {
    const shown = async (name: string) => {
      const each = makePlace()
      try {
        fakeFfprobe(each, name)
        const [stream] = (await read(each, { path: put(each, name) })).streams ?? []
        return [stream?.width, stream?.height, stream?.orientation, stream?.shown]
      } finally {
        each.remove()
      }
    }
    expect(await shown("turned-90.mp4")).toEqual([64, 48, { mirror: false, turn: 90 }, { width: 48, height: 64 }])
    expect(await shown("turned-180.mp4")).toEqual([64, 48, { mirror: false, turn: 180 }, { width: 64, height: 48 }])
    expect(await shown("mirrored.mp4")).toEqual([64, 48, { mirror: true, turn: 0 }, { width: 64, height: 48 }])
    expect(await shown("wide-samples.mp4")).toEqual([64, 48, { mirror: false, turn: 0 }, { width: 85, height: 48 }])
  })

  test("carries no text its header holds", async () => {
    const path = put(place, "subtitled.mp4")
    fakeFfprobe(place, "subtitled.mp4")
    const result = await read(place, { path })
    expect(result.streams?.map(({ type }) => type)).toEqual(["video", "audio", "subtitle", "data"])
    const given = JSON.stringify(result)
    for (const word of ["A title a person wrote", "jpn", "Handler", "isom"]) expect(given).not.toContain(word)
  })
})

describe("what probe gives of a sound", () => {
  test("is the header of its one stream, and the length a WAV declares", async () => {
    const path = put(place, "tone.wav")
    fakeFfprobe(place, "tone.wav")
    expect(await read(place, { path })).toMatchObject({
      kind: "wav",
      size_bytes: 4044,
      declared_bytes: 4044,
      container: { duration: { seconds: 0.25 }, bit_rate: 129_408 },
      stream_count: 1,
      streams: [{ index: 0, type: "audio", codec: "pcm_s16le", sample_rate: 8000, channels: 1, bits_per_sample: 16 }],
      programs: [{ name: "ffprobe", version: FAKE_VERSION }],
    })
  })

  test("says why a container that declares a length gives none", async () => {
    const path = put(place, "tone-piped.wav")
    fakeFfprobe(place, "tone-piped.wav")
    const result = await read(place, { path })
    expect(result.absent).toEqual({ declared_bytes: "The header was written before the file's length was known." })
    expect(result.declared_bytes).toBeUndefined()
    expect(result).toMatchObject({ size_bytes: 4044, stream_count: 1 })
  })

  test("says why a file written as a stream has no duration, no bit rate and no declared length", async () => {
    const path = put(place, "tone-piped.mkv")
    fakeFfprobe(place, "tone-piped.mkv")
    const result = await read(place, { path })
    expect(result).toMatchObject({ kind: "matroska", size_bytes: 1459, stream_count: 1 })
    expect(result.absent).toEqual({
      declared_bytes: "The segment's length is not known: the file was written as a stream.",
    })
    expect(result.container).toEqual({
      absent: {
        duration: "ffprobe gives none.",
        bit_rate: "ffprobe gives no duration to divide the file's size by.",
      },
    })
  })

  test("has no declared length for a kind whose container declares none", async () => {
    const path = put(place, "tone.flac")
    fakeFfprobe(place, "tone.flac")
    const result = await read(place, { path })
    expect(result).toMatchObject({ kind: "flac", size_bytes: 1056, stream_count: 1 })
    expect([result.declared_bytes, result.absent]).toEqual([undefined, undefined])
  })

  test("is a sound in a video's container, told as that container", async () => {
    const path = put(place, "sound.m4a", "renamed.wav")
    fakeFfprobe(place, "sound.m4a")
    const result = await read(place, { path, limit: 5 })
    expect(result).toMatchObject({ kind: "mp4", stream_count: 1, streams: [{ type: "audio", codec: "aac" }] })
    expect(runsOf(place.bin, "ffprobe").at(-1)).toContain("-f mov -i /dev/fd/3")
  })
})
