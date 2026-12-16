import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { isAbortError } from "../errors"
import { contextOf, fakeBuild, fakeProgram, makePlace, runsOf, type Place } from "../programs/programs.testing"
import { decodeFile } from "./decode"
import {
  NEWEST,
  OLDEST,
  VERSIONS,
  decodingPath,
  fakeDecode,
  put,
  recordingPath,
  replay,
  untilStarted,
} from "./file.testing"
import { read } from "./read.testing"
import { DECODE_NOTE, type FileReadOutput } from "./schemas"

let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => place.remove())

/** Decodes a file through the tool, as an entry point does. */
const decode = (path: string, more: Record<string, unknown> = {}) => read(place, { method: "decode", path, ...more })

/** What a result names the two fakes as, once each was asked what it is. */
const RAN: FileReadOutput["programs"] = [
  { name: "ffprobe", version: VERSIONS[NEWEST] },
  { name: "ffmpeg", version: VERSIONS[NEWEST] },
]

/** The run of a fake on a file, among the runs it recorded. */
const runOnFile = (program: "ffprobe" | "ffmpeg") => runsOf(place.bin, program).find((run) => run.includes("/dev/fd/"))

describe("decode of a video or a sound", () => {
  test("gives what was counted of each stream, how the decoding ended and what the programs said", async () => {
    const path = put(place, "clip.mp4")
    fakeDecode(place, "clip.mp4")
    expect(await decode(path)).toEqual({
      report_version: 1,
      method: "decode",
      path,
      kind: "mp4",
      size_bytes: 4729,
      declared_bytes: 4729,
      stream_count: 2,
      decoded: [
        {
          index: 0,
          type: "video",
          codec: "h264",
          attached_picture: false,
          frames: 10,
          header_frames: 10,
          time_base: { num: 1, den: 10240 },
          first_frame: { ticks: 0, seconds: 0 },
          last_frame: { ticks: 9216, seconds: 0.9 },
          spacing: { even: true, shortest: { ticks: 1024, seconds: 0.1 }, longest: { ticks: 1024, seconds: 0.1 } },
        },
        {
          index: 1,
          type: "audio",
          codec: "aac",
          samples: 22050,
          channels: 1,
          sample_rate: 44100,
          time_base: { num: 1, den: 44100 },
          first_sample: { ticks: 0, seconds: 0 },
          last_sample: { ticks: 22049, seconds: 0.499977 },
        },
      ],
      ended: "end_of_file",
      reported: [],
      programs: RAN,
      failed: [],
      not_run: [],
      note: DECODE_NOTE,
    })
  })

  test("is that build's count: another build decodes more samples of the same sound", async () => {
    const path = put(place, "clip.mp4")
    fakeDecode(place, "clip.mp4", { build: OLDEST })
    const result = await decode(path)
    expect(result.decoded?.[1]).toMatchObject({ samples: 22528, last_sample: { ticks: 22527 } })
    expect(result.programs).toEqual([
      { name: "ffprobe", version: VERSIONS[OLDEST] },
      { name: "ffmpeg", version: VERSIONS[OLDEST] },
    ])
  })

  test("gives the frames that decode beside those the header counts, each named for what it is", async () => {
    const path = put(place, "cut.mp4")
    fakeDecode(place, "cut.mp4")
    const result = await decode(path)
    expect(result).toMatchObject({ size_bytes: 2172, declared_bytes: 2715, ended: "end_of_file", reported: [] })
    expect(result.decoded).toMatchObject([{ frames: 9, header_frames: 30, last_frame: { seconds: 1.1 } }])
    expect([result.failed, result.not_run]).toEqual([[], []])
  })

  test("says that the frames of a video with a variable frame rate are not evenly spaced", async () => {
    for (const name of ["uneven.mp4", "uneven.mkv"]) {
      place.remove()
      place = makePlace()
      const path = put(place, name)
      fakeDecode(place, name)
      const [video] = (await decode(path)).decoded ?? []
      expect([name, video?.frames, video?.spacing?.even]).toEqual([name, 11, false])
      expect([video?.spacing?.shortest.seconds, video?.spacing?.longest.seconds]).toEqual([0.1, 0.3])
    }
  })

  test("gives each time as the file stores it, also where its streams do not start at 0", async () => {
    const path = put(place, "late.mkv")
    fakeDecode(place, "late.mkv")
    const [video, sound] = (await decode(path)).decoded ?? []
    expect(video).toMatchObject({
      frames: 10,
      time_base: { num: 1, den: 1000 },
      first_frame: { ticks: 10_000, seconds: 10 },
      last_frame: { ticks: 10_900, seconds: 10.9 },
      spacing: { even: true },
    })
    expect(sound).toMatchObject({
      samples: 2000,
      first_sample: { ticks: 80_000, seconds: 10 },
      last_sample: { ticks: 81_999, seconds: 10.249875 },
    })
    // The timestamps are kept as the file gives them, before anything else is said of the run.
    expect(runOnFile("ffmpeg")).toContain("-filter_complex_threads 4 -copyts -noautorotate")
  })

  test("carries what the decoder said of a damaged file that it decoded to its end", async () => {
    const path = put(place, "damaged.mp4")
    fakeDecode(place, "damaged.mp4")
    const result = await decode(path, { limit: 2 })
    expect(result).toMatchObject({ ended: "end_of_file", failed: [], cut: { reported: 3 } })
    expect(result.decoded).toMatchObject([{ frames: 29, header_frames: 30, spacing: { even: false } }])
    expect(result.reported).toEqual([
      "[h264 @ 0x*] Invalid NAL unit size (-57 > 56).",
      "[h264 @ 0x*] missing picture in access unit with size 60",
    ])
  })

  test("decodes no subtitle, and counts it among the file's streams", async () => {
    const path = put(place, "subtitled.mkv")
    fakeDecode(place, "subtitled.mkv")
    const result = await decode(path)
    expect([result.stream_count, result.decoded?.map(({ index, type }) => [index, type])]).toEqual([
      4,
      [
        [0, "video"],
        [1, "audio"],
      ],
    ])
    expect(runOnFile("ffmpeg")).toContain("-f matroska -i /dev/fd/3 -map 0:0 -map 0:1 -fps_mode passthrough")
  })

  test("caps the streams it lists, and counts those it left out", async () => {
    const path = put(place, "two-of-each.mp4")
    fakeDecode(place, "two-of-each.mp4")
    const result = await decode(path, { limit: 1 })
    expect(result).toMatchObject({ stream_count: 4, ended: "end_of_file", cut: { decoded: 3 } })
    expect(result.decoded?.map(({ index }) => index)).toEqual([0])
    expect(runOnFile("ffmpeg")).toContain("-map 0:0 -map 0:1 -map 0:2 -map 0:3")
  })
})

describe("decode of a picture", () => {
  test("gives the frames that decode beside those the package counted in the file's structure", async () => {
    const path = put(place, "animated.gif")
    fakeDecode(place, "animated.gif")
    const result = await decode(path)
    expect(result).toMatchObject({ kind: "gif", stream_count: 1, ended: "end_of_file", programs: RAN })
    expect(result.picture).toMatchObject({ width: 20, height: 12, frames: 5, animation: { seconds: 1 } })
    expect(result.decoded).toEqual([
      {
        index: 0,
        type: "video",
        codec: "gif",
        attached_picture: false,
        frames: 5,
        time_base: { num: 1, den: 100 },
        first_frame: { ticks: 0, seconds: 0 },
        last_frame: { ticks: 80, seconds: 0.8 },
        spacing: { even: true, shortest: { ticks: 20, seconds: 0.2 }, longest: { ticks: 20, seconds: 0.2 } },
        absent: { header_frames: "The package reads a picture's frames itself: see `picture`." },
      },
    ])
    expect(result.note).toBe(DECODE_NOTE)
  })

  test("reads an animated PNG through the demuxer that reads its frames, and a still one through its own", async () => {
    const animated = put(place, "animated.png")
    fakeDecode(place, "animated.png")
    const result = await decode(animated)
    expect([result.picture?.frames, result.decoded?.[0]?.frames, result.decoded?.[0]?.codec]).toEqual([3, 3, "apng"])
    expect(runOnFile("ffprobe")).toContain("-f apng -i /dev/fd/3 -show_format")
    expect(runOnFile("ffmpeg")).toContain(
      "-f apng -i /dev/fd/3 -map 0:0 -fps_mode passthrough -enc_time_base:0 1:100000",
    )
    place.remove()
    place = makePlace()
    const still = put(place, "still.png")
    fakeDecode(place, "still.png")
    expect((await decode(still)).decoded).toMatchObject([{ frames: 1, codec: "png" }])
    expect(runOnFile("ffmpeg")).toContain("-f png_pipe -i /dev/fd/3 -map 0:0")
  })

  test("reads an animation of one frame as an animation: its frame is not the still picture before it", async () => {
    const path = put(place, "fallback.png")
    fakeDecode(place, "fallback.png")
    const result = await decode(path)
    expect(result.picture).toMatchObject({ frames: 1, animation: { loop_count: 0 } })
    expect(result.decoded).toMatchObject([{ frames: 1, codec: "apng", time_base: { num: 1, den: 100000 } }])
    expect(runOnFile("ffprobe")).toContain("-f apng -i /dev/fd/3")
    expect(runOnFile("ffmpeg")).toContain("-f apng -i /dev/fd/3 -map 0:0")
  })

  test("decodes each image of an ICO as a stream of its own", async () => {
    const path = put(place, "icons.ico")
    fakeDecode(place, "icons.ico")
    const result = await decode(path)
    expect([result.picture?.image_count, result.stream_count]).toEqual([2, 2])
    expect(result.decoded?.map(({ index, codec, frames }) => [index, codec, frames])).toEqual([
      [0, "png", 1],
      [1, "bmp", 1],
    ])
  })

  test("says that an animated WebP failed to decode, beside the frames the package counted", async () => {
    const path = put(place, "animated.webp")
    const says = `echo "[webp @ 0xffff869ae860] image data not found" >&2; /bin/cat "${recordingPath("animated.webp", NEWEST)}"`
    fakeDecode(place, "animated.webp", { probe: says, exit: 69 })
    const result = await decode(path)
    expect(result.picture).toMatchObject({ width: 20, height: 12, frames: 5 })
    expect(result).toMatchObject({
      ended: "failed",
      failed: [{ what: "decode", reason: "program_failed", program: "ffmpeg", detail: "ffmpeg ended with exit 69." }],
      not_run: [],
    })
    expect(result.decoded).toMatchObject([
      { frames: 0, absent: { first_frame: "No frame of the stream was decoded." } },
    ])
    // What ffprobe said comes before what ffmpeg said: each said the same of the picture, ffmpeg twice running.
    expect(result.reported.slice(0, 3)).toEqual([
      "[webp @ 0x*] image data not found",
      "[webp @ 0x*] image data not found",
      "[vist#0:0/webp @ 0x*] [dec:webp @ 0x*] Decoding error: Invalid data found when processing input",
    ])
  })

  test("says that an SVG is drawn, not decoded, and asks no program", async () => {
    const path = put(place, "mark.svg")
    fakeDecode(place, "mark.svg")
    expect(await decode(path)).toEqual({
      report_version: 1,
      method: "decode",
      path,
      kind: "svg",
      size_bytes: 261,
      picture: { root: { width: "20mm", height: "12mm", view_box: "0 0 20 12" } },
      reported: [],
      programs: [],
      failed: [],
      not_run: [
        {
          what: "decode",
          reason: "nothing_to_decode",
          detail: "An SVG holds no frame to decode: it has no pixels until it is drawn, and a decode draws nothing.",
        },
      ],
      note: DECODE_NOTE,
    })
    expect([runsOf(place.bin, "ffprobe"), runsOf(place.bin, "ffmpeg")]).toEqual([[], []])
  })
})

describe("decode of a file there is nothing to decode in", () => {
  test("says so of a file that holds no video and no sound, and does not start ffmpeg", async () => {
    const path = put(place, "clip.mp4")
    const printed = JSON.stringify({
      streams: [{ index: 0, codec_type: "subtitle", codec_name: "mov_text" }],
      format: {},
    })
    fakeDecode(place, "clip.mp4", { probe: `echo '${printed}'` })
    const result = await decode(path)
    expect(result).toMatchObject({ stream_count: 1, failed: [], programs: [RAN[0]!] })
    expect(result.not_run).toEqual([
      {
        what: "decode",
        reason: "nothing_to_decode",
        detail: "The file holds no video and no sound stream, and a decode reads no other.",
      },
    ])
    expect([result.decoded, result.ended, runsOf(place.bin, "ffmpeg")]).toEqual([undefined, undefined, []])
  })

  test("lists each stream whose codec the build does not decode, and decodes the others", async () => {
    const path = put(place, "clip.mp4")
    const streams = [
      { index: 0, codec_type: "video", codec_name: "h264", time_base: "1/10240", nb_frames: "10" },
      { index: 1, codec_type: "audio", codec_name: "aac", channels: 1 },
      { index: 2, codec_type: "video", codec_name: "prores", time_base: "1/25" },
    ]
    fakeDecode(place, "clip.mp4", { probe: `echo '${JSON.stringify({ streams, format: {} })}'` })
    const result = await decode(path)
    expect(result.not_run).toEqual([
      {
        what: "decode",
        index: 2,
        reason: "build_lacks",
        program: "ffmpeg",
        lacks: ["decoder for codec prores"],
        detail: "This build of ffmpeg (9.1) lacks decoder for codec prores.",
      },
    ])
    expect(result).toMatchObject({ stream_count: 3, ended: "end_of_file" })
    expect(result.decoded?.map(({ index, frames, samples }) => [index, frames, samples])).toEqual([
      [0, 10, undefined],
      [1, undefined, 22050],
    ])
  })

  test("lists at most a hundred streams it did not decode, and counts the rest", async () => {
    const path = put(place, "clip.mp4")
    const streams = Array.from({ length: 130 }, (_, index) => ({ index, codec_type: "audio", codec_name: "nope" }))
    fakeDecode(place, "clip.mp4", { probe: `echo '${JSON.stringify({ streams, format: {} })}'` })
    const result = await decode(path)
    expect([result.stream_count, result.not_run.length, result.cut]).toEqual([130, 100, { not_run: 30 }])
    expect(result.not_run.at(-1)).toMatchObject({ index: 99, reason: "build_lacks" })
    expect([result.decoded, result.ended, runOnFile("ffmpeg")]).toEqual([undefined, undefined, undefined])
  })
})

describe("decode without its programs", () => {
  const missing = (program: "ffprobe" | "ffmpeg"): FileReadOutput["not_run"][number] => ({
    what: "decode",
    reason: "program_missing",
    program,
    detail: `${program} is in no directory of PATH that is searched. A person installs it, or names it with the ${program}_path setting.`,
  })

  test("still gives what the package read itself, and names both programs in one result", async () => {
    const path = put(place, "cut.mp4")
    expect(await decode(path)).toEqual({
      report_version: 1,
      method: "decode",
      path,
      kind: "mp4",
      size_bytes: 2172,
      declared_bytes: 2715,
      reported: [],
      programs: [],
      failed: [],
      not_run: [missing("ffprobe"), missing("ffmpeg")],
      note: DECODE_NOTE,
    })
  })

  test("names ffprobe alone where ffmpeg is there, and decodes nothing without the streams it reads", async () => {
    const path = put(place, "clip.mp4")
    fakeBuild(place.bin, "ffmpeg", NEWEST, replay("clip.mp4"))
    const result = await decode(path)
    expect(result.not_run).toEqual([missing("ffprobe")])
    expect([result.decoded, result.ended, runOnFile("ffmpeg")]).toEqual([undefined, undefined, undefined])
    expect(result.programs).toEqual([RAN[1]!])
  })

  test("names ffmpeg alone where ffprobe is there, and still counts the file's streams", async () => {
    const path = put(place, "clip.mp4")
    fakeBuild(place.bin, "ffprobe", NEWEST, `/bin/cat "${recordingPath("clip.mp4", NEWEST)}"`)
    const result = await decode(path)
    expect(result.not_run).toEqual([missing("ffmpeg")])
    expect([result.stream_count, result.decoded, result.ended, result.programs]).toEqual([
      2,
      undefined,
      undefined,
      [RAN[0]!],
    ])
  })

  test("says that the time passed before ffmpeg had said what its build holds, where ffprobe is missing", async () => {
    const path = put(place, "clip.mp4")
    // It says its version, and takes longer than the call has for anything else it is asked.
    fakeProgram(place.bin, "ffmpeg", 'case "$2" in -version) echo "ffmpeg version 9.1" ;; *) /bin/sleep 30 ;; esac')
    const started = performance.now()
    const result = await decodeFile({ method: "decode", path }, contextOf(place), 1500)
    expect(performance.now() - started).toBeLessThan(10_000)
    expect(result.not_run).toEqual([
      missing("ffprobe"),
      {
        what: "decode",
        reason: "time_limit",
        program: "ffmpeg",
        detail: "The call's time of 2 seconds passed before ffmpeg was started.",
      },
    ])
    expect([result.decoded, result.ended]).toEqual([undefined, undefined])
  })

  test("still gives a picture's facts", async () => {
    const path = put(place, "animated.gif")
    const result = await decode(path)
    expect(result.picture).toMatchObject({ frames: 5 })
    expect(result.not_run.map(({ what, program }) => [what, program])).toEqual([
      ["decode", "ffprobe"],
      ["decode", "ffmpeg"],
    ])
  })
})

describe("decode with an ffprobe that gives no streams", () => {
  test("lists the decode as failed, carries what the program said, and does not start ffmpeg", async () => {
    const path = put(place, "clip.mp4")
    const said = "[mov,mp4,m4a,3gp,3g2,mj2 @ 0x55d0c8a3e2c0] moov atom not found"
    fakeDecode(place, "clip.mp4", { probe: `echo "${said}" >&2; echo "{}"; exit 1` })
    const result = await decode(path)
    expect(result.failed).toEqual([
      { what: "decode", reason: "program_failed", program: "ffprobe", detail: "ffprobe ended with exit 1." },
    ])
    expect(result.reported).toEqual(["[mov,mp4,m4a,3gp,3g2,mj2 @ 0x*] moov atom not found"])
    expect([result.not_run, result.stream_count, result.decoded, result.ended]).toEqual([
      [],
      undefined,
      undefined,
      undefined,
    ])
    expect(runsOf(place.bin, "ffmpeg")).toEqual([])
  })

  test("says that ffprobe printed no header, where its streams are not numbered as they are listed", async () => {
    const path = put(place, "clip.mp4")
    fakeDecode(place, "clip.mp4", { probe: `echo '{"streams": [{"index": 4, "codec_type": "video"}], "format": {}}'` })
    expect((await decode(path)).failed).toEqual([
      {
        what: "decode",
        reason: "unreadable_output",
        program: "ffprobe",
        detail: "ffprobe printed no header that can be read.",
      },
    ])
  })
})

describe("decode within the call's time", () => {
  test("gives what it counted up to there, says that the time stopped it, and lists the rest as not run", async () => {
    const path = put(place, "clip.mp4")
    fakeDecode(place, "clip.mp4", { decode: `/bin/cat "${decodingPath("clip.mp4", NEWEST)}"; /bin/sleep 30` })
    const started = performance.now()
    const result = await decodeFile({ method: "decode", path }, contextOf(place), 1500)
    expect(performance.now() - started).toBeLessThan(10_000)
    expect(result).toMatchObject({ ended: "time_limit", stream_count: 2, failed: [], reported: [] })
    expect(result.decoded?.map(({ frames, samples }) => frames ?? samples)).toEqual([10, 22050])
    expect(result.not_run).toMatchObject([{ what: "decode", reason: "time_limit", program: "ffmpeg" }])
  })

  test("decodes nothing where no time is left, and still says what the file is", async () => {
    const path = put(place, "clip.mp4")
    fakeDecode(place, "clip.mp4")
    const result = await decodeFile({ method: "decode", path }, contextOf(place), 0)
    expect(result).toMatchObject({ kind: "mp4", size_bytes: 4729, declared_bytes: 4729, programs: [] })
    expect(result.not_run).toEqual([
      {
        what: "decode",
        reason: "time_limit",
        program: "ffprobe",
        detail: "The call's time of 0 seconds passed before ffprobe had read the header.",
      },
    ])
    expect([runsOf(place.bin, "ffprobe"), runsOf(place.bin, "ffmpeg")]).toEqual([[], []])
  })

  test("gives no result where the call was cancelled", async () => {
    const call = new AbortController()
    const path = put(place, "clip.mp4")
    fakeDecode(place, "clip.mp4", { decode: "/bin/sleep 30" })
    const result = decodeFile({ method: "decode", path }, { ...contextOf(place), signal: call.signal }).catch(
      (error: unknown) => error,
    )
    await untilStarted(place, "ffmpeg")
    call.abort()
    expect(isAbortError(await result)).toBe(true)
  })

  test("keeps what stopped the whole decoding where the streams it left out fill the list", async () => {
    const path = put(place, "clip.mp4")
    const unknown = Array.from({ length: 130 }, (_, index) => ({
      index: index + 1,
      codec_type: "audio",
      codec_name: "nope",
    }))
    const video = { index: 0, codec_type: "video", codec_name: "h264", time_base: "1/10240" }
    fakeDecode(place, "clip.mp4", {
      probe: `echo '${JSON.stringify({ streams: [video, ...unknown], format: {} })}'`,
      decode: `/bin/cat "${decodingPath("silent.mp4", NEWEST)}"; /bin/sleep 30`,
    })
    const result = await decodeFile({ method: "decode", path }, contextOf(place), 1500)
    expect(result).toMatchObject({ ended: "time_limit", stream_count: 131, cut: { not_run: 31 } })
    expect(result.decoded).toMatchObject([{ index: 0, frames: 10 }])
    expect(result.not_run).toHaveLength(100)
    expect(result.not_run[0]).toMatchObject({ what: "decode", reason: "time_limit", program: "ffmpeg" })
    expect(result.not_run[0]).not.toHaveProperty("index")
    expect(result.not_run[1]).toMatchObject({ index: 1, reason: "build_lacks" })
  })
})
