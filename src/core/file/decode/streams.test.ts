import { describe, expect, test } from "bun:test"
import { GIVES_NONE, NO_SUCH_VALUE } from "../container/header"
import { parseSaid, type Section } from "../container/said"
import { NEWEST, OLDEST, fixture, recorded, type RecordedBuild } from "../file.testing"
import { streamsToDecode } from "./streams"

/** The streams a decode reads of a fixture, as a build of ffprobe read its header. */
function read(name: string, build: RecordedBuild = NEWEST) {
  return streamsToDecode(parseSaid(recorded(build, name))!, fixture(name).length)
}

/** The streams a decode reads of what ffprobe would have printed for these streams, each numbered by its place. */
function of(streams: readonly Section[]) {
  return streamsToDecode({ format: {}, streams: streams.map((stream, index) => ({ index, ...stream })) }, 1000)
}

describe("the streams a decode reads", () => {
  test("are a file's videos and sounds, each with what the counting needs of the header", () => {
    for (const build of [OLDEST, NEWEST] as const) {
      expect([build, read("clip.mp4", build)]).toEqual([
        build,
        {
          streamCount: 2,
          streams: [
            {
              index: 0,
              type: "video",
              codec: "h264",
              headerFrames: 10,
              attachedPicture: false,
              timeBase: { num: 1, den: 10240 },
              absent: {},
            },
            { index: 1, type: "audio", codec: "aac", channels: 1, absent: {} },
          ],
        },
      ])
    }
  })

  test("are none of a file's subtitles, data streams and attachments, which are still counted as streams", () => {
    for (const name of ["subtitled.mkv", "subtitled.mp4"]) {
      const decoded = read(name)
      expect([name, decoded?.streamCount, decoded?.streams.map(({ index, type }) => [index, type])]).toEqual([
        name,
        4,
        [
          [0, "video"],
          [1, "audio"],
        ],
      ])
    }
    expect(of([{ codec_type: "subtitle", codec_name: "subrip" }])).toEqual({ streamCount: 1, streams: [] })
  })

  test("keep the place each has in the file, whatever stands before it", () => {
    const decoded = of([
      { codec_type: "data" },
      { codec_type: "audio", codec_name: "aac", channels: 2 },
      { codec_type: "subtitle" },
      { codec_type: "video", codec_name: "h264", time_base: "1/90000" },
    ])
    expect(decoded?.streams.map(({ index, type }) => [index, type])).toEqual([
      [1, "audio"],
      [3, "video"],
    ])
  })

  test("carry why the header counts no frames: it gives none, or the stream is a picture attached to the file", () => {
    expect(read("clip.mkv")?.streams[0]).toMatchObject({ timeBase: { num: 1, den: 1000 } })
    expect(read("clip.mkv")?.streams[0]?.absent).toEqual({ header_frames: GIVES_NONE })
    expect(read("clip.mkv")?.streams[0]?.headerFrames).toBeUndefined()
    expect(read("cover.mp3")?.streams).toEqual([
      { index: 0, type: "audio", codec: "mp3", channels: 1, absent: {} },
      {
        index: 1,
        type: "video",
        codec: "mjpeg",
        headerFrames: undefined,
        attachedPicture: true,
        timeBase: { num: 1, den: 90000 },
        absent: { header_frames: "A picture attached to the file has none." },
      },
    ])
  })

  test("are each image of an ICO, and the one stream of any other picture", () => {
    expect(read("icons.ico")?.streams.map(({ index, codec, timeBase }) => [index, codec, timeBase?.den])).toEqual([
      [0, "png", 90000],
      [1, "bmp", 90000],
    ])
    expect(read("animated.gif")?.streams).toMatchObject([{ codec: "gif", timeBase: { num: 1, den: 100 } }])
    expect(read("animated.png")?.streams).toMatchObject([{ codec: "apng", timeBase: { num: 1, den: 100000 } }])
    expect(read("animated.webp")?.streams).toMatchObject([{ codec: "webp", timeBase: { num: 1, den: 25 } }])
  })

  test("have no codec, no time base and no channels where ffprobe prints none, with the reason", () => {
    const decoded = of([
      { codec_type: "video", codec_name: "unknown", time_base: "0/0" },
      { codec_type: "audio", codec_name: "a title a person wrote", channels: 0 },
    ])
    expect(decoded?.streams).toMatchObject([
      { index: 0, type: "video", absent: { codec: GIVES_NONE, header_frames: GIVES_NONE } },
      { index: 1, type: "audio", absent: { codec: NO_SUCH_VALUE, channels: GIVES_NONE } },
    ])
    expect(decoded?.streams.map(({ codec, timeBase, channels }) => [codec, timeBase, channels])).toEqual([
      [undefined, undefined, undefined],
      [undefined, undefined, undefined],
    ])
  })

  test("are all of them, however many a file holds", () => {
    const decoded = of(Array.from({ length: 300 }, () => ({ codec_type: "audio", codec_name: "aac", channels: 1 })))
    expect([decoded?.streamCount, decoded?.streams.length, decoded?.streams.at(-1)?.index]).toEqual([300, 300, 299])
  })

  test("are not read from streams that are not numbered as they are listed", () => {
    const said = { format: {}, streams: [{ index: 1, codec_type: "video" }] }
    expect(streamsToDecode(said, 1000)).toBeUndefined()
  })
})
