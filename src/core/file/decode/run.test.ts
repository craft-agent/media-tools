import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { rmSync } from "node:fs"
import { join } from "node:path"
import { openJudged, type JudgedFile } from "../../judged"
import { createPrograms, type Programs, type ProgramUse } from "../../programs/call"
import { contextOf, fakeBuild, makePlace, runsOf, type Place } from "../../programs/programs.testing"
import type { Demuxer } from "../../programs/run"
import { startTimeLimit, type TimeLimit } from "../../result"
import type { ToolContext } from "../../tool"
import { NEWEST, OLDEST, VERSIONS, put, replay, type RecordedBuild } from "../file.testing"
import { streamsOf } from "./decode.testing"
import { decodeStreams, type Decoding } from "./run"
import type { DecodeStream } from "./streams"

let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => place.remove())

/** How a file is decoded in a test. */
type How = {
  demuxer?: Demuxer
  build?: RecordedBuild
  /** A line of shell in place of what the build did when it decoded the file; `false` for no ffmpeg at all. */
  decode?: string | false
  /** The streams ffmpeg is asked for, in place of those the build's ffprobe read. */
  streams?: readonly DecodeStream[]
  timeoutMs?: number
  ctx?: ToolContext
  /** Takes the fake ffmpeg away once its build has said that it holds what the run needs. */
  vanishing?: true
  /** Opens the file again for the program in place of the file's own way, which it is handed with the call's time. */
  reopen?: (file: JudgedFile, time: TimeLimit) => ReturnType<JudgedFile["reopen"]>
}

/** What a decoding gave, with the programs that said their version for it and the lines of each stream. */
type Decoded = Decoding & { used: ProgramUse[]; lines: number[] | undefined }

/** Decodes a fixture put into the place, as the file read does: the file judged, then handed on. */
async function decoded(name: string, how: How = {}): Promise<Decoded> {
  const build = how.build ?? NEWEST
  if (how.decode !== false) fakeBuild(place.bin, "ffmpeg", build, how.decode ?? replay(name, build))
  const ctx = how.ctx ?? contextOf(place)
  const time = startTimeLimit(how.timeoutMs ?? 60_000, ctx.signal)
  const judged = await openJudged(put(place, name), ctx)
  const { reopen } = how
  const file = reopen === undefined ? judged : { ...judged, reopen: () => reopen(judged, time) }
  const asked = createPrograms({ ...ctx, signal: time.signal })
  const programs: Programs = {
    ...asked,
    async check(need) {
      const ready = await asked.check(need)
      if (how.vanishing && "muxers" in need) rmSync(join(place.bin, "ffmpeg"))
      return ready
    },
  }
  try {
    const streams = how.streams ?? streamsOf(name, build)
    const decoding = await decodeStreams(file, how.demuxer ?? "mov", streams, { programs, time })
    return { ...decoding, used: programs.used(), lines: decoding.counted?.map(({ tally }) => tally.lines) }
  } finally {
    time.end()
    await judged.close()
  }
}

/** The run of the fake ffmpeg on a file, among the runs it recorded: the one that writes the lines. */
function runOnFile(): string | undefined {
  return runsOf(place.bin, "ffmpeg").find((run) => run.includes("framecrc"))
}

/** What every run on a file starts with, up to the demuxer. */
const START =
  "-nostdin -hide_banner -loglevel error -filter_threads 4 -filter_complex_threads 4 -copyts -noautorotate -threads 4 -protocol_whitelist file"

/** What every run on a file ends with. */
const LINES = "-threads 4 -c:v rawvideo -c:a pcm_s16le -f framecrc -"

describe("a decoding through ffmpeg", () => {
  test("counts the lines of each video and each sound, and says that the file came to its end", async () => {
    const read = await decoded("clip.mp4")
    expect(read).toMatchObject({ ended: "end_of_file", reported: [], notRun: [], lines: [10, 22] })
    expect(read.failed).toBeUndefined()
    expect(read.counted?.map(({ stream }) => [stream.index, stream.type])).toEqual([
      [0, "video"],
      [1, "audio"],
    ])
    expect(read.used).toEqual([{ name: "ffmpeg", version: VERSIONS[NEWEST] }])
  })

  test("is one run: each stream by its place, with its timestamps as stored, the frame sync off, a video in its own time base", async () => {
    await decoded("clip.mp4")
    expect(runOnFile()).toBe(
      `${START} -enable_drefs 0 -use_absolute_path 0 -f mov -i /dev/fd/3 -map 0:0 -map 0:1 -fps_mode passthrough -enc_time_base:0 1:10240 ${LINES}`,
    )
    expect(runsOf(place.bin, "ffmpeg").filter((run) => run.includes("/dev/fd/"))).toHaveLength(1)
  })

  test("asks the build what it holds before the run, each question once", async () => {
    await decoded("two-of-each.mp4")
    const asked = runsOf(place.bin, "ffmpeg").filter((run) => !run.includes("/dev/fd/"))
    expect(asked.sort()).toEqual(
      ["-codecs", "-demuxers", "-encoders", "-h long", "-muxers", "-protocols", "-version"].map(
        (question) => `-hide_banner ${question}`,
      ),
    )
  })

  test("turns the frame sync off by the name the build has for it", async () => {
    await decoded("clip.mp4", { build: OLDEST })
    expect(runOnFile()).toContain("-map 0:0 -map 0:1 -vsync passthrough -enc_time_base:0 1:10240")
  })

  test("names each stream by its place in the file, and a time base for each video among them", async () => {
    const runs: readonly (readonly [string, Demuxer, string])[] = [
      [
        "two-of-each.mp4",
        "mov",
        "-map 0:0 -map 0:1 -map 0:2 -map 0:3 -fps_mode passthrough -enc_time_base:0 1:10240 -enc_time_base:1 1:10240",
      ],
      ["subtitled.mkv", "matroska", "-map 0:0 -map 0:1 -fps_mode passthrough -enc_time_base:0 1:1000"],
      ["cover.mp3", "mp3", "-map 0:0 -map 0:1 -fps_mode passthrough -enc_time_base:1 1:90000"],
      ["tone.wav", "wav", "-map 0:0 -fps_mode passthrough"],
      ["animated.png", "apng", "-map 0:0 -fps_mode passthrough -enc_time_base:0 1:100000"],
    ]
    for (const [name, demuxer, told] of runs) {
      place.remove()
      place = makePlace()
      const read = await decoded(name, { demuxer })
      const input = demuxer === "mov" ? "-enable_drefs 0 -use_absolute_path 0 -f mov" : `-f ${demuxer}`
      const run = `${START} ${input} -i /dev/fd/3 ${told} ${LINES}`
      expect([name, read.ended, runOnFile()]).toEqual([name, "end_of_file", run])
    }
  })

  test("reads the file it was handed: descriptor 3 holds the bytes of the judged file", async () => {
    const read = await decoded("clip.mp4", { decode: `/usr/bin/wc -c < /dev/fd/3 >&2; ${replay("clip.mp4")}` })
    expect([read.reported, read.lines]).toEqual([["4729"], [10, 22]])
  })

  test("carries what the decoder said of a file it decoded to its end, with the addresses taken out", async () => {
    const read = await decoded("damaged.mp4")
    expect([read.ended, read.failed, read.lines]).toEqual(["end_of_file", undefined, [29]])
    expect(read.reported).toEqual([
      "[h264 @ 0x*] Invalid NAL unit size (-57 > 56).",
      "[h264 @ 0x*] missing picture in access unit with size 60",
      "[h264 @ 0x*] Invalid NAL unit size (-57 > 56).",
      "[h264 @ 0x*] Error splitting the input into NAL units.",
      "[vist#0:0/h264 @ 0x*] [dec:h264 @ 0x*] Decoding error: Invalid data found when processing input",
    ])
  })

  test("counts what decoded of a file that was cut short, of which one build says a word and another none", async () => {
    const newest = await decoded("cut.mp4")
    expect([newest.ended, newest.lines, newest.reported]).toEqual(["end_of_file", [9], []])
    place.remove()
    place = makePlace()
    const oldest = await decoded("cut.mp4", { build: OLDEST })
    expect([oldest.ended, oldest.lines, oldest.reported.length]).toEqual(["end_of_file", [9], 10])
    expect(oldest.reported[0]).toBe("[mov,mp4,m4a,3gp,3g2,mj2 @ 0x*] stream 0, offset 0x*: partial file")
  })
})
