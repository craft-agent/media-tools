import { describe, expect, test } from "bun:test"
import type { Stream } from "../file/container/header"
import { pickStream, storeOf } from "./stream"

describe("how a codec keeps a stream's samples", () => {
  test.each([
    "pcm_u8",
    "pcm_s8",
    "pcm_s16le",
    "pcm_s16be",
    "pcm_s24le",
    "pcm_s24be",
    "pcm_s32le",
    "pcm_s32be",
    "flac",
    "alac",
  ])("%s: as whole numbers of the bits given", (codec) => {
    expect(storeOf(codec, 16)).toEqual({ store: { numbers: "whole", bits: 16 }, lossy: false })
    expect(storeOf(codec, 1)).toEqual({ store: { numbers: "whole", bits: 1 }, lossy: false })
    expect(storeOf(codec, 32)).toEqual({ store: { numbers: "whole", bits: 32 }, lossy: false })
  })

  test.each([undefined, 0, 33, 64, 16.5])("as nothing known where the bits are %p, and without loss", (bits) => {
    expect(storeOf("flac", bits)).toEqual({ lossy: false })
  })

  test.each(["pcm_f32le", "pcm_f32be", "pcm_f64le", "pcm_f64be"])("%s: as floating point", (codec) => {
    expect(storeOf(codec, 32)).toEqual({ store: { numbers: "floating" }, lossy: false })
    expect(storeOf(codec, undefined)).toEqual({ store: { numbers: "floating" }, lossy: false })
  })

  test.each([
    "mp2",
    "mp3",
    "aac",
    "vorbis",
    "opus",
    "ac3",
    "eac3",
    "pcm_alaw",
    "pcm_mulaw",
    "adpcm_ms",
    "adpcm_ima_wav",
  ])("%s: with loss, and as nothing known", (codec) => {
    expect(storeOf(codec, 16)).toEqual({ lossy: true })
    expect(storeOf(codec, undefined)).toEqual({ lossy: true })
  })

  // A codec the package knows neither of may keep every sample, or do so only as it was set.
  test.each(["truehd", "wavpack", "dts", "pcm_s64le", "toString", "", undefined])(
    "%p: with no word of loss, and as nothing known",
    (codec) => {
      expect(storeOf(codec, 16)).toEqual({})
    },
  )
})

/** The streams of a file, by the type of each. */
function streams(...types: Stream["type"][]): Stream[] {
  return types.map((type, index) => ({ index, type }))
}

/** What the pick refuses with. */
function refused(of: Stream[], asked: number | undefined): unknown {
  try {
    return pickStream(of, asked)
  } catch (error) {
    return error
  }
}

describe("the sound stream a call asks for", () => {
  test("is the one sound stream where the call names none", () => {
    expect(pickStream(streams("video", "audio", "subtitle"), undefined)).toEqual({ index: 1, type: "audio" })
  })

  test("is the one the call names", () => {
    expect(pickStream(streams("audio", "video", "audio"), 2)).toEqual({ index: 2, type: "audio" })
    expect(pickStream(streams("video", "audio"), 1)).toEqual({ index: 1, type: "audio" })
  })

  test.each([undefined, 0, 1])("is refused in a file with no sound, whatever is asked: %p", (asked) => {
    expect(refused(streams("video", "data"), asked)).toMatchObject({
      code: "invalid_argument",
      message: "The file holds no sound stream.",
    })
  })

  test.each([
    [streams("audio", "audio"), "2 sound streams, at 0 and 1", [0, 1]],
    [streams("audio", "video", "audio", "audio"), "3 sound streams, at 0, 2 and 3", [0, 2, 3]],
  ])("is refused where several are there and none is named", (of, said, indexes) => {
    expect(refused(of, undefined)).toMatchObject({
      code: "invalid_argument",
      message: `The file holds ${said}, and the call names none: \`stream\` says which to measure.`,
      details: { streams: indexes },
    })
  })

  test.each([
    [streams("video", "audio"), 0, "its one sound stream is at 1", [1]],
    [streams("audio"), 7, "its one sound stream is at 0", [0]],
    [streams("audio", "video", "audio"), 1, "its sound streams are at 0 and 2", [0, 2]],
  ])("is refused where the one named is no sound, or no stream", (of, asked, said, indexes) => {
    expect(refused(of, asked)).toMatchObject({
      code: "invalid_argument",
      message: `Stream ${asked} of the file is no sound stream: ${said}.`,
      details: { streams: indexes },
    })
  })
})
