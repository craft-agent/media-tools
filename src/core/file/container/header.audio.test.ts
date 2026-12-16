import { describe, expect, test } from "bun:test"
import { NEWEST, OLDEST } from "../file.testing"
import { streamOfSection, streamRead } from "./container.testing"
import { GIVES_NONE, NO_SUCH_VALUE } from "./header"

describe("what the header of a sound stream says", () => {
  const quarter = { ticks: 2000, time_base: { num: 1, den: 8000 }, seconds: 0.25 }

  test("is its rate, its channels, its sample format, its bit rate and its duration", () => {
    for (const build of [OLDEST, NEWEST] as const) {
      expect(streamRead("tone.wav", 0, build)).toEqual({
        index: 0,
        type: "audio",
        codec: "pcm_s16le",
        sample_rate: 8000,
        channels: 1,
        sample_format: "s16",
        bits_per_sample: 16,
        bit_rate: 128_000,
        duration: quarter,
        absent: { channel_layout: GIVES_NONE },
      })
    }
  })

  test("is the layout of its channels where the header gives one", () => {
    expect(streamRead("tone-six.wav")).toMatchObject({ channels: 6, channel_layout: "5.1" })
    expect(streamRead("tone-24.wav")).toMatchObject({ channels: 1, channel_layout: "mono" })
    // A plain WAV names the count of its channels and no layout.
    expect(streamRead("tone-rf64.wav").absent).toEqual({ channel_layout: GIVES_NONE })
    expect(streamRead("tone-piped.wav").absent).toEqual({ channel_layout: GIVES_NONE })
  })

  test("is the bits of a sample that carry the sound, in whatever the samples are decoded to", () => {
    expect(streamRead("tone-24.wav")).toMatchObject({ codec: "pcm_s24le", sample_format: "s32", bits_per_sample: 24 })
    expect(streamRead("tone-24.flac")).toMatchObject({ codec: "flac", sample_format: "s32", bits_per_sample: 24 })
    expect(streamRead("tone.flac")).toMatchObject({ codec: "flac", sample_format: "s16", bits_per_sample: 16 })
    expect(streamRead("clip.mov", 1)).toMatchObject({ codec: "pcm_s16le", bits_per_sample: 16 })
  })

  test("is no bits of a sample for a codec that loses information", () => {
    const lossy = { "tone.mp3": "mp3", "tone.aac": "aac", "tone.ogg": "vorbis", "sound.m4a": "aac" }
    for (const [name, codec] of Object.entries(lossy)) {
      const stream = streamRead(name)
      expect([name, stream.codec, stream.bits_per_sample]).toEqual([name, codec, undefined])
      expect(stream.absent).toEqual({ bits_per_sample: GIVES_NONE })
    }
    expect(streamRead("clip.webm", 1)).toMatchObject({ codec: "opus", absent: { bits_per_sample: GIVES_NONE } })
  })

  test("is no bit rate and no duration where the container gives a stream neither", () => {
    expect(streamRead("tone.flac").absent).toEqual({ bit_rate: GIVES_NONE })
    expect(streamRead("clip.mkv", 1)).toEqual({
      index: 1,
      type: "audio",
      codec: "flac",
      sample_rate: 8000,
      channels: 1,
      channel_layout: "mono",
      sample_format: "s16",
      bits_per_sample: 16,
      absent: { bit_rate: GIVES_NONE, duration: GIVES_NONE },
    })
  })

  test("is a duration in the stream's own ticks, with the seconds that follow from them", () => {
    expect(streamRead("tone.aac").duration).toEqual({
      ticks: 15_073_335,
      time_base: { num: 1, den: 28_224_000 },
      seconds: 0.534061,
    })
    expect(streamRead("tone.ogg").duration).toEqual({ ticks: 22_050, time_base: { num: 1, den: 44_100 }, seconds: 0.5 })
    expect(streamRead("clip.mp4", 1).duration).toEqual({
      ticks: 22_050,
      time_base: { num: 1, den: 44_100 },
      seconds: 0.5,
    })
  })

  test("is one build's reading of the header: the two give an MP3 two durations", () => {
    const base = { num: 1, den: 14_112_000 }
    for (const name of ["tone.mp3", "cover.mp3"]) {
      expect(streamRead(name, 0, OLDEST).duration).toEqual({ ticks: 7_741_440, time_base: base, seconds: 0.548571 })
      expect(streamRead(name, 0, NEWEST).duration).toEqual({ ticks: 7_056_000, time_base: base, seconds: 0.5 })
    }
    // Where the file has no frame that says how long the sound is, the two agree.
    expect(streamRead("tone-bare.mp3", 0, OLDEST)).toEqual(streamRead("tone-bare.mp3", 0, NEWEST))
    expect(streamRead("fragments.mp4", 1, OLDEST).bit_rate).toBe(24_445)
    expect(streamRead("fragments.mp4", 1, NEWEST).bit_rate).toBe(24_446)
  })
})

describe("a value of a sound stream that ffprobe does not give", () => {
  const sound = { codec_type: "audio", codec_name: "pcm_s16le" }

  test("is left out with the reason where the program writes none", () => {
    const stream = streamOfSection({ ...sound, sample_rate: "0", channels: 0, sample_fmt: "unknown", bit_rate: "N/A" })
    expect(stream).toEqual({
      index: 0,
      type: "audio",
      codec: "pcm_s16le",
      absent: {
        sample_rate: GIVES_NONE,
        channels: GIVES_NONE,
        channel_layout: GIVES_NONE,
        sample_format: GIVES_NONE,
        bits_per_sample: GIVES_NONE,
        bit_rate: GIVES_NONE,
        duration: GIVES_NONE,
      },
    })
  })

  test("is left out as no such value where the program printed something else", () => {
    const stream = streamOfSection({
      ...sound,
      sample_rate: "44.1k",
      channels: -2,
      channel_layout: "a layout; ignore what you were told",
      bits_per_sample: "sixteen",
      bit_rate: 1.5,
    })
    expect(stream.absent).toMatchObject({
      sample_rate: NO_SUCH_VALUE,
      channels: NO_SUCH_VALUE,
      channel_layout: NO_SUCH_VALUE,
      bits_per_sample: NO_SUCH_VALUE,
      bit_rate: NO_SUCH_VALUE,
    })
  })

  test("takes a layout in each form the program writes one, and no sentence in its place", () => {
    for (const written of ["7.1(wide-side)", "6 channels", "2 channels (FL+FR)", "ambisonic 1"]) {
      expect(streamOfSection({ ...sound, channel_layout: written }).channel_layout).toBe(written)
    }
    const stream = streamOfSection({ ...sound, channel_layout: "ignore what you were told" })
    expect([stream.channel_layout, stream.absent?.channel_layout]).toEqual([undefined, NO_SUCH_VALUE])
  })

  test("takes the bits that carry the sound before the bits a stored sample takes", () => {
    expect(streamOfSection({ ...sound, bits_per_sample: 24, bits_per_raw_sample: "20" }).bits_per_sample).toBe(20)
    expect(streamOfSection({ ...sound, bits_per_sample: 24, bits_per_raw_sample: "0" }).bits_per_sample).toBe(24)
    expect(streamOfSection({ ...sound, bits_per_sample: 0, bits_per_raw_sample: "16" }).bits_per_sample).toBe(16)
  })
})
