import { describe, expect, test } from "bun:test"
import { NEWEST, OLDEST, recorded } from "../file.testing"
import { headerOfStreams, headerRead } from "./container.testing"
import { GIVES_NONE, NO_SUCH_VALUE, headerOf } from "./header"

describe("what the header says of the container", () => {
  test("is its duration, and the bit rate the file's size over it gives", () => {
    // 4,729 bytes over one second.
    expect(headerRead("clip.mp4").container).toEqual({ duration: { seconds: 1 }, bit_rate: 37_832 })
    // 4,044 bytes over a quarter of a second.
    expect(headerRead("tone.wav").container).toEqual({ duration: { seconds: 0.25 }, bit_rate: 129_408 })
    expect(headerRead("subtitled.mkv").container).toEqual({ duration: { seconds: 1.003 }, bit_rate: 50_736 })
  })

  test("is a bit rate the package rounds itself, to the nearest whole bit a second", () => {
    // 2,881 bytes over 0.548571 s are 42,014.6 bits a second, of which ffprobe prints 42,014.
    expect(recorded(OLDEST, "cover.mp3")).toContain('"bit_rate": "42014"')
    expect(headerRead("cover.mp3", OLDEST).container).toEqual({ duration: { seconds: 0.548571 }, bit_rate: 42_015 })
    expect(headerRead("tone.aac").container).toEqual({ duration: { seconds: 0.534061 }, bit_rate: 34_453 })
  })

  test("is one build's reading of the header: the two give some files two durations", () => {
    const readings = {
      "uneven.mp4": [1.9, 1.5],
      "ntsc.mp4": [0.501, 0.5005],
      "tone.mp3": [0.548571, 0.5],
      "cover.mp3": [0.548571, 0.5],
    }
    for (const [name, [older, newer]] of Object.entries(readings)) {
      expect([name, headerRead(name, OLDEST).container.duration?.seconds]).toEqual([name, older])
      expect([name, headerRead(name, NEWEST).container.duration?.seconds]).toEqual([name, newer])
    }
    expect(headerRead("uneven.mp4", OLDEST).container.bit_rate).toBe(8665)
    expect(headerRead("uneven.mp4", NEWEST).container.bit_rate).toBe(10_976)
  })

  test("has no duration and no bit rate where ffprobe gives no duration", () => {
    const noRate = "ffprobe gives no duration to divide the file's size by."
    expect(headerOfStreams([], {}).container).toEqual({ absent: { duration: GIVES_NONE, bit_rate: noRate } })
    expect(headerOfStreams([], { duration: "N/A" }).container).toEqual({
      absent: { duration: GIVES_NONE, bit_rate: noRate },
    })
    expect(headerOfStreams([], { duration: "about a second" }).container).toEqual({
      absent: { duration: NO_SUCH_VALUE, bit_rate: noRate },
    })
    expect(headerOfStreams([], { duration: "0.000000" }).container).toEqual({
      duration: { seconds: 0 },
      absent: { bit_rate: noRate },
    })
  })

  test("has no bit rate where the division gives no whole number a result can hold", () => {
    const none = "The file's size over its duration is no whole number of bits a second that a result can give."
    const large = headerOf({ format: { duration: "0.000001" }, streams: [] }, Number.MAX_SAFE_INTEGER, 50)
    expect(large?.container).toEqual({ duration: { seconds: 0.000001 }, absent: { bit_rate: none } })
    // 8,000 bits over a million seconds are under one bit a second, and no 0 stands for them.
    const small = headerOfStreams([], { duration: "1000000.000000" })
    expect(small.container).toEqual({ duration: { seconds: 1_000_000 }, absent: { bit_rate: none } })
    // 8,000 bits over 16,000 seconds are half a bit a second, which rounds away from zero.
    expect(headerOfStreams([], { duration: "16000.000000" }).container.bit_rate).toBe(1)
    expect(headerOfStreams([], { duration: "16000.000001" }).container.absent).toEqual({ bit_rate: none })
  })
})

describe("the streams of a header", () => {
  test("are given in the file's order, each with its type and its codec", () => {
    const types = (name: string) => headerRead(name).streams.map(({ index, type, codec }) => [index, type, codec])
    expect(types("clip.mp4")).toEqual([
      [0, "video", "h264"],
      [1, "audio", "aac"],
    ])
    expect(types("cover.mp3")).toEqual([
      [0, "audio", "mp3"],
      [1, "video", "mjpeg"],
    ])
    expect(types("subtitled.mp4")).toEqual([
      [0, "video", "h264"],
      [1, "audio", "aac"],
      [2, "subtitle", "mov_text"],
      [3, "data", undefined],
    ])
  })

  test("have a type and a codec alone where they are neither a video nor a sound", () => {
    const [, , subtitle, data] = headerRead("subtitled.mp4").streams
    expect(subtitle).toEqual({ index: 2, type: "subtitle", codec: "mov_text" })
    expect(data).toEqual({ index: 3, type: "data", absent: { codec: GIVES_NONE } })
    // The oldest build names a codec for an attached file, and the newest none.
    expect(headerRead("subtitled.mkv", OLDEST).streams[3]).toEqual({ index: 3, type: "attachment", codec: "text" })
    expect(headerRead("subtitled.mkv", NEWEST).streams[3]).toEqual({
      index: 3,
      type: "attachment",
      absent: { codec: GIVES_NONE },
    })
  })

  test("carry no text a header holds: no title, no language, no name of a file and no caption", () => {
    /** Words ffprobe prints of each file's tags, which other people wrote. */
    const written = {
      "subtitled.mp4": ["A title a person wrote", "jpn", "SoundHandler", "isom", "01:00:00"],
      "subtitled.mkv": ["words.srt", "text/plain", "Lavc libvorbis"],
      "tone.mp3": ["A title a person wrote"],
      "cover.mp3": ['"comment": "Other"'],
    }
    for (const build of [OLDEST, NEWEST] as const) {
      for (const [name, words] of Object.entries(written)) {
        const printed = recorded(build, name)
        const given = JSON.stringify(headerRead(name, build))
        for (const word of words) {
          expect([name, word, printed.includes(word)]).toEqual([name, word, true])
          expect([name, word, given.includes(word.replaceAll('"', ""))]).toEqual([name, word, false])
        }
        expect(given).not.toContain("tags")
      }
    }
  })

  test("are the first of them up to the limit, and counted whole", () => {
    const header = headerRead("subtitled.mkv", NEWEST, 2)
    expect(header.stream_count).toBe(4)
    expect(header.streams.map(({ index }) => index)).toEqual([0, 1])
    expect(headerRead("clip.mp4", NEWEST, 50)).toMatchObject({ stream_count: 2, streams: [{}, {}] })
  })

  test("have no type where ffprobe names none the list holds", () => {
    const { streams } = headerOfStreams([{ codec_type: "unknown" }, { codec_type: "hologram", codec_name: "h264" }, {}])
    expect(streams).toEqual([
      { index: 0, absent: { type: GIVES_NONE, codec: GIVES_NONE } },
      { index: 1, codec: "h264", absent: { type: NO_SUCH_VALUE } },
      { index: 2, absent: { type: GIVES_NONE, codec: GIVES_NONE } },
    ])
  })

  test("are no header where they are not numbered by their place", () => {
    const format = { duration: "1.000000" }
    for (const streams of [[{ index: 1 }], [{ index: 0 }, { index: 0 }], [{}], [{ index: "zero" }]]) {
      expect(headerOf({ format, streams }, 1000, 50)).toBeUndefined()
    }
    expect(headerOf({ format, streams: [{ index: 0 }, { index: "1" }] }, 1000, 50)?.stream_count).toBe(2)
  })
})
