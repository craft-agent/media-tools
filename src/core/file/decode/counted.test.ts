import { describe, expect, test } from "bun:test"
import { NEWEST, OLDEST, type RecordedBuild } from "../file.testing"
import { decodedOf } from "./counted"
import { countedOf, tallies } from "./decode.testing"
import type { DecodeStream } from "./streams"

/** What a result says of each stream of a fixture, from what a build of ffprobe and of ffmpeg gave for it. */
function entries(name: string, build: RecordedBuild = NEWEST, ofPicture = false) {
  return countedOf(name, build).map((counted) => decodedOf(counted, ofPicture))
}

const VIDEO: DecodeStream = {
  index: 0,
  type: "video",
  codec: "h264",
  headerFrames: 3,
  attachedPicture: false,
  timeBase: { num: 1, den: 1000 },
  absent: {},
}

/** A frame's line of the first stream. */
const frame = (time: number | bigint, duration = 1, size = 4) =>
  `0, ${time}, ${time}, ${duration}, ${size}, 0x7ca36805\n`

/** What a result says of a video whose frames ffmpeg wrote at these times, in the stream's own time base. */
const video = (times: readonly number[], stream = VIDEO, above = "#tb 0: 1/1000\n") =>
  decodedOf({ stream, tally: tallies(above + times.map((time) => frame(time)).join(""))[0]! }, false)

describe("what a result says of a video that was decoded", () => {
  test("is its frames beside the header's, when the first and the last come, and how they are spaced", () => {
    for (const build of [OLDEST, NEWEST] as const) {
      expect([build, entries("uneven.mp4", build)]).toEqual([
        build,
        [
          {
            index: 0,
            type: "video",
            codec: "h264",
            attached_picture: false,
            frames: 11,
            header_frames: 11,
            time_base: { num: 1, den: 10240 },
            first_frame: { ticks: 0, seconds: 0 },
            last_frame: { ticks: 18432, seconds: 1.8 },
            spacing: {
              even: false,
              shortest: { ticks: 1024, seconds: 0.1 },
              longest: { ticks: 3072, seconds: 0.3 },
            },
          },
        ],
      ])
    }
  })

  test("gives the frames that decoded beside another count in the header", () => {
    for (const build of [OLDEST, NEWEST] as const) {
      expect(entries("cut.mp4", build)).toMatchObject([
        { frames: 9, header_frames: 30, last_frame: { ticks: 11264, seconds: 1.1 }, spacing: { even: false } },
      ])
      expect(entries("damaged.mp4", build)).toMatchObject([{ frames: 29, header_frames: 30 }])
    }
  })

  test("gives a time to the microsecond, from the ticks and the time base ffmpeg wrote", () => {
    expect(entries("ntsc.mp4")).toMatchObject([
      {
        frames: 15,
        time_base: { num: 1, den: 30000 },
        last_frame: { ticks: 14014, seconds: 0.467133 },
        spacing: { even: true, shortest: { ticks: 1001, seconds: 0.033367 } },
      },
    ])
    expect(video([-1500, -500, 500])).toMatchObject({
      first_frame: { ticks: -1500, seconds: -1.5 },
      spacing: { shortest: { ticks: 1000, seconds: 1 } },
    })
  })

  test("says why the header counts no frames, where it counts none", () => {
    expect(entries("clip.mkv")[0]).toMatchObject({ frames: 10, absent: { header_frames: "ffprobe gives none." } })
    expect(entries("clip.mkv")[0]).not.toHaveProperty("header_frames")
  })

  test("gives one frame its time and no spacing, and a picture attached to a sound as one", () => {
    expect(entries("cover.mp3")[1]).toEqual({
      index: 1,
      type: "video",
      codec: "mjpeg",
      attached_picture: true,
      frames: 1,
      time_base: { num: 1, den: 90000 },
      first_frame: { ticks: 0, seconds: 0 },
      last_frame: { ticks: 0, seconds: 0 },
      absent: {
        header_frames: "A picture attached to the file has none.",
        spacing: "A stream of one frame has no spacing.",
      },
    })
  })

  test("sends a reader of a picture's frames to what the package read of them, whatever ffprobe counts", () => {
    const [gif] = entries("animated.gif", NEWEST, true)
    expect(gif).toMatchObject({ codec: "gif", frames: 5, spacing: { even: true, shortest: { ticks: 20 } } })
    expect(gif?.absent).toEqual({ header_frames: "The package reads a picture's frames itself: see `picture`." })
    expect(gif).not.toHaveProperty("header_frames")
    expect(entries("icons.ico", NEWEST, true).map(({ index, codec, frames }) => [index, codec, frames])).toEqual([
      [0, "png", 1],
      [1, "bmp", 1],
    ])
  })

  test("counts no frame where none decoded, and gives no time", () => {
    const [webp] = entries("animated.webp", NEWEST, true)
    const none = "No frame of the stream was decoded."
    expect(webp).toEqual({
      index: 0,
      type: "video",
      codec: "webp",
      attached_picture: false,
      frames: 0,
      absent: {
        header_frames: "The package reads a picture's frames itself: see `picture`.",
        first_frame: none,
        last_frame: none,
        spacing: none,
      },
    })
  })

  test("gives no time that is not the stored one: the header had no time base, or ffmpeg wrote another", () => {
    const unknown = video([0, 40, 80], { ...VIDEO, timeBase: undefined })
    expect(unknown).toMatchObject({ frames: 3, header_frames: 3 })
    expect(unknown.absent).toEqual({
      first_frame: "ffprobe gives no time base for the stream, so its frames' times could not be kept as stored.",
      last_frame: "ffprobe gives no time base for the stream, so its frames' times could not be kept as stored.",
      spacing: "ffprobe gives no time base for the stream, so its frames' times could not be kept as stored.",
    })
    const other = video([0, 1, 2], VIDEO, "#tb 0: 1/25\n")
    expect(Object.keys(other).sort()).toEqual([
      "absent",
      "attached_picture",
      "codec",
      "frames",
      "header_frames",
      "index",
      "type",
    ])
    expect(other.absent?.spacing).toBe(
      "ffmpeg wrote the stream's times in another time base than its own, so they are not the stored ones.",
    )
    expect(video([0, 1, 2], VIDEO, "").absent?.first_frame).toBe("ffmpeg wrote no time base for the stream.")
  })

  test("gives no time where a frame came without one, and none past what a number holds", () => {
    const untimed = decodedOf(
      { stream: VIDEO, tally: tallies(`#tb 0: 1/1000\n${frame(0)}${frame(-(2n ** 63n))}`)[0]! },
      false,
    )
    expect([untimed.frames, untimed.absent?.last_frame]).toEqual([
      2,
      "A frame came without a timestamp, so the stream's times are not known.",
    ])
    const far = decodedOf({ stream: VIDEO, tally: tallies(`#tb 0: 1/1000\n${frame(0)}${frame(2n ** 60n)}`)[0]! }, false)
    expect(far).toMatchObject({ frames: 2, first_frame: { ticks: 0, seconds: 0 } })
    expect(far.absent).toEqual({
      last_frame: "The time is past what a number holds.",
      spacing: "The time is past what a number holds.",
    })
  })
})
