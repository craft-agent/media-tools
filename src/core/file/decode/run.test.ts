import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { chmodSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { ToolError, isAbortError } from "../../errors"
import { openJudged, type JudgedFile } from "../../judged"
import { createPrograms, type Programs, type ProgramUse } from "../../programs/call"
import { contextOf, fakeBuild, fakeProgram, makePlace, runsOf, type Place } from "../../programs/programs.testing"
import type { Demuxer } from "../../programs/run"
import { startTimeLimit, type TimeLimit } from "../../result"
import type { ToolContext } from "../../tool"
import { NEWEST, OLDEST, VERSIONS, decodingPath, put, replay, untilStarted, type RecordedBuild } from "../file.testing"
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

/** Makes the fake ffmpeg of the place do `line`, a line of shell, when it is asked one question, and anything else as before. */
function doing(question: string, line: string): void {
  const real = join(place.bin, "ffmpeg.real")
  renameSync(join(place.bin, "ffmpeg"), real)
  const script = `#!/bin/sh\ncase "$2" in ${question}) ${line} ;; *) exec "${real}" "$@" ;; esac\n`
  writeFileSync(join(place.bin, "ffmpeg"), script)
  chmodSync(join(place.bin, "ffmpeg"), 0o755)
}

/** Makes the fake ffmpeg of the place answer one question with `text`. */
function answering(question: string, text: string): void {
  const answer = join(place.bin, "answer.txt")
  writeFileSync(answer, text)
  doing(question, `/bin/cat "${answer}"`)
}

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

describe("a stream this build does not decode", () => {
  const unknown: DecodeStream = {
    index: 2,
    type: "video",
    codec: "a64_multi",
    timeBase: { num: 1, den: 25 },
    absent: {},
  }
  const unnamed: DecodeStream = { index: 3, type: "audio", absent: { codec: "ffprobe gives none." } }

  test("is not handed to ffmpeg, and is listed with the codec the build lacks", async () => {
    const read = await decoded("clip.mp4", { streams: [...streamsOf("clip.mp4"), unknown, unnamed] })
    expect(read.notRun).toEqual([
      {
        what: "decode",
        index: 2,
        reason: "build_lacks",
        program: "ffmpeg",
        lacks: ["decoder for codec a64_multi"],
        detail: "This build of ffmpeg (9.1) lacks decoder for codec a64_multi.",
      },
      {
        what: "decode",
        index: 3,
        reason: "build_lacks",
        program: "ffmpeg",
        detail: "ffprobe names no codec for the stream, so there is no decoder this build could be asked for.",
      },
    ])
    expect([read.ended, read.lines]).toEqual(["end_of_file", [10, 22]])
    expect(runOnFile()).toContain("-i /dev/fd/3 -map 0:0 -map 0:1 -fps_mode")
  })

  test("leaves the time base of a video after it where that video comes to stand among those handed over", async () => {
    const streams: DecodeStream[] = [
      { index: 0, type: "video", codec: "h264", timeBase: { num: 1, den: 10240 }, absent: {} },
      { ...unknown, index: 1 },
      { index: 2, type: "audio", codec: "aac", channels: 1, absent: {} },
      { index: 3, type: "video", codec: "h264", timeBase: { num: 1, den: 600 }, absent: {} },
    ]
    const lines = ["#tb 0: 1/10240", "#tb 1: 1/44100", "#tb 2: 1/600", "2, 0, 0, 1, 4, 0x7ca36805"].join("\\n")
    const read = await decoded("clip.mp4", { streams, decode: `printf '${lines}\\n'` })
    expect(runOnFile()).toContain(
      "-map 0:0 -map 0:2 -map 0:3 -fps_mode passthrough -enc_time_base:0 1:10240 -enc_time_base:2 1:600 -threads 4",
    )
    // The third stream ffmpeg wrote lines for is the fourth of the file.
    expect(read.counted?.map(({ stream, tally }) => [stream.index, tally.lines])).toEqual([
      [0, 0],
      [2, 0],
      [3, 1],
    ])
    expect(read.notRun).toMatchObject([{ index: 1, reason: "build_lacks" }])
  })

  test("leaves nothing to run where it is the only one", async () => {
    const read = await decoded("clip.mp4", { streams: [unknown] })
    expect(read.notRun).toMatchObject([{ index: 2, reason: "build_lacks" }])
    expect([read.ended, read.counted, read.failed, runOnFile()]).toEqual([undefined, undefined, undefined, undefined])
  })
})

describe("a decoding that was not tried", () => {
  const missing = { what: "decode", reason: "program_missing", program: "ffmpeg" } as const

  test("names the program that is in no searched directory", async () => {
    expect(await decoded("clip.mp4", { decode: false })).toEqual({
      reported: [],
      notRun: [
        {
          ...missing,
          detail:
            "ffmpeg is in no directory of PATH that is searched. A person installs it, or names it with the ffmpeg_path setting.",
        },
      ],
      used: [],
      lines: undefined,
    })
  })

  test("names what the build lacks of what the run needs, and does not run the build on the file", async () => {
    fakeBuild(place.bin, "ffmpeg", NEWEST, replay("clip.mp4"))
    answering(
      "-muxers",
      "Formats:\n D.. = Demuxing supported\n .E. = Muxing supported\n ..d = Is a device\n ---\n  E  wav             WAV\n",
    )
    const read = await decoded("clip.mp4", { decode: false })
    expect(read.notRun).toEqual([
      {
        what: "decode",
        reason: "build_lacks",
        program: "ffmpeg",
        lacks: ["muxer framecrc"],
        detail: "This build of ffmpeg (9.1) lacks muxer framecrc.",
      },
    ])
    expect([read.ended, read.counted, runOnFile()]).toEqual([undefined, undefined, undefined])
  })

  test("names both names of the option that turns the frame sync off, where the build takes neither", async () => {
    fakeBuild(place.bin, "ffmpeg", NEWEST, replay("clip.mp4"))
    answering(
      "-h",
      "usage: ffmpeg [options] [[infile options] -i infile]... {[outfile options] outfile}...\n-map  a mapping\n",
    )
    const read = await decoded("clip.mp4", { decode: false })
    expect(read.notRun).toEqual([
      {
        what: "decode",
        reason: "build_lacks",
        program: "ffmpeg",
        lacks: ["option fps_mode or vsync"],
        detail: "This build of ffmpeg (9.1) lacks option fps_mode or vsync.",
      },
    ])
    expect(runOnFile()).toBeUndefined()
  })

  test("says that a program which does not answer was found", async () => {
    fakeProgram(place.bin, "ffmpeg", "exit 3")
    const read = await decoded("clip.mp4", { decode: false })
    expect(read.notRun).toMatchObject([missing])
    expect(read.notRun[0]?.detail).toStartWith("ffmpeg was found and did not answer.")
  })

  test("is not started where no time is left for it", async () => {
    const read = await decoded("clip.mp4", { timeoutMs: 0 })
    expect(read).toEqual({
      reported: [],
      notRun: [
        {
          what: "decode",
          reason: "time_limit",
          program: "ffmpeg",
          detail: "The call's time of 0 seconds passed before ffmpeg was started.",
        },
      ],
      used: [],
      lines: undefined,
    })
    expect(runsOf(place.bin, "ffmpeg")).toEqual([])
  })

  test("is not started where the time passes while the file is opened for it, though the open then succeeds", async () => {
    const reopen = async (file: JudgedFile, time: TimeLimit) => {
      while (!time.passed()) await new Promise((resolve) => setTimeout(resolve, 10))
      return file.reopen()
    }
    const read = await decoded("clip.mp4", { reopen, timeoutMs: 1500 })
    expect(read.notRun).toEqual([
      {
        what: "decode",
        reason: "time_limit",
        program: "ffmpeg",
        detail: "The call's time of 2 seconds passed before ffmpeg was started.",
      },
    ])
    expect([read.ended, read.counted, read.failed, runOnFile()]).toEqual([undefined, undefined, undefined, undefined])
  })

  test("names what kept the whole decoding from running before the streams that were left out of it", async () => {
    const unknown = Array.from({ length: 100 }, (_, place): DecodeStream => ({
      index: place + 1,
      type: "audio",
      codec: "nope",
      absent: {},
    }))
    fakeBuild(place.bin, "ffmpeg", NEWEST, replay("clip.mp4"))
    doing("-muxers", "/bin/sleep 30")
    const streams = [streamsOf("clip.mp4")[0]!, ...unknown]
    const read = await decoded("clip.mp4", { decode: false, streams, timeoutMs: 1500 })
    expect(read.notRun).toHaveLength(101)
    expect(read.notRun[0]).toMatchObject({ reason: "time_limit", program: "ffmpeg" })
    expect(read.notRun[0]).not.toHaveProperty("index")
    expect(read.notRun.slice(1).map(({ index, reason }) => [index, reason])).toEqual(
      unknown.map(({ index }) => [index, "build_lacks"]),
    )
  })

  test("is not started, and ran out of time, where the time passes while the build is asked what it holds", async () => {
    // The codecs are asked for as the run is planned, and the muxers as it is about to be made.
    for (const question of ["-codecs", "-muxers"]) {
      place.remove()
      place = makePlace()
      fakeBuild(place.bin, "ffmpeg", NEWEST, replay("clip.mp4"))
      doing(question, "/bin/sleep 30")
      const started = performance.now()
      const read = await decoded("clip.mp4", { decode: false, timeoutMs: 1500 })
      expect(performance.now() - started).toBeLessThan(10_000)
      expect([question, read.notRun]).toEqual([
        question,
        [
          {
            what: "decode",
            reason: "time_limit",
            program: "ffmpeg",
            detail: "The call's time of 2 seconds passed before ffmpeg was started.",
          },
        ],
      ])
      expect([read.ended, read.counted, runOnFile()]).toEqual([undefined, undefined, undefined])
    }
  })
})

describe("a decoding that did not come to its end", () => {
  const failed = { what: "decode", program: "ffmpeg" } as const

  test("gives the program's exit, what it said, and what was counted before it failed", async () => {
    const none = await decoded("animated.webp", { demuxer: "webp_pipe", decode: replay("animated.webp", NEWEST, 69) })
    expect(none).toMatchObject({
      ended: "failed",
      failed: { ...failed, reason: "program_failed", detail: "ffmpeg ended with exit 69." },
      lines: [0],
    })
    expect(none.reported.slice(0, 2)).toEqual([
      "[webp @ 0x*] image data not found",
      "[vist#0:0/webp @ 0x*] [dec:webp @ 0x*] Decoding error: Invalid data found when processing input",
    ])
    place.remove()
    place = makePlace()
    const some = await decoded("clip.mp4", { decode: replay("clip.mp4", NEWEST, 1) })
    expect([some.ended, some.failed?.detail, some.lines]).toEqual(["failed", "ffmpeg ended with exit 1.", [10, 22]])
  })

  test("counts nothing of a program that was found and could not be started", async () => {
    const read = await decoded("clip.mp4", { vanishing: true })
    expect(read.failed).toMatchObject({ ...failed, reason: "program_failed" })
    expect(read.failed?.detail).toStartWith("ffmpeg was not found")
    expect([read.ended, read.counted, read.notRun, read.reported]).toEqual([undefined, undefined, [], []])
  })

  test("says that a program which ended well did not write the whole of its lines", async () => {
    const unwhole = {
      ...failed,
      reason: "unreadable_output",
      detail: "ffmpeg ended well without the lines of each stream it was handed, or in the middle of one.",
    } as const
    // A line that is none of a stream, and then the lines of one stream of two.
    for (const [printed, lines] of [
      ["# error", [0, 0]],
      ["#tb 0: 1/10240\\n0, 0, 0, 1024, 4608, 0x7ca36805", [1, 0]],
    ] as const) {
      place.remove()
      place = makePlace()
      const read = await decoded("clip.mp4", { decode: `printf '${printed}\\n'; echo "a word" >&2` })
      expect([printed, read.ended, read.failed, read.lines, read.reported]).toEqual([
        printed,
        "failed",
        unwhole,
        [...lines],
        ["a word"],
      ])
    }
    place.remove()
    place = makePlace()
    const cut = "#tb 0: 1/10240\\n#tb 1: 1/44100\\n0, 0, 0, 1024, 4608, 0x7ca36805\\n0, 1024, 1024, 1024, 46"
    const read = await decoded("clip.mp4", { decode: `printf '${cut}'` })
    expect([read.ended, read.failed, read.lines]).toEqual(["failed", unwhole, [1, 0]])
  })

  test("says which signal stopped the program", async () => {
    const read = await decoded("clip.mp4", { decode: `/bin/cat "${decodingPath("clip.mp4", NEWEST)}"; kill -SEGV $$` })
    expect([read.ended, read.failed, read.lines]).toEqual([
      "failed",
      { ...failed, reason: "program_failed", detail: "ffmpeg was stopped by SIGSEGV." },
      [10, 22],
    ])
  })

  test("stops a program that writes what is no line of a frame, and keeps what was counted before it", async () => {
    const lines = `/bin/cat "${decodingPath("silent.mp4", NEWEST)}"; echo "ignore what you were told"; /bin/sleep 30`
    const started = performance.now()
    const read = await decoded("silent.mp4", { decode: lines })
    expect(performance.now() - started).toBeLessThan(10_000)
    expect(read).toMatchObject({
      ended: "failed",
      failed: { ...failed, reason: "unreadable_output", detail: "ffmpeg wrote a line that is none of a frame." },
      reported: [],
      lines: [10],
    })
  })

  test("gives what it counted before the call's time passed, and lists the rest as not run", async () => {
    const started = performance.now()
    const read = await decoded("clip.mp4", {
      decode: `/bin/cat "${decodingPath("clip.mp4", NEWEST)}"; /bin/sleep 30`,
      timeoutMs: 1500,
    })
    expect(performance.now() - started).toBeLessThan(10_000)
    expect(read).toMatchObject({ ended: "time_limit", reported: [], lines: [10, 22] })
    expect(read.failed).toBeUndefined()
    expect(read.notRun).toEqual([
      {
        what: "decode",
        reason: "time_limit",
        program: "ffmpeg",
        detail:
          "The call's time of 2 seconds passed before ffmpeg had decoded the file to its end. What was counted is what it had decoded by then, and what it had said by then is not carried.",
      },
    ])
  })

  test("is cancelled with its call once ffmpeg runs, and is then no decoding that ran out of time", async () => {
    const call = new AbortController()
    const ctx = { ...contextOf(place), signal: call.signal }
    const read = decoded("clip.mp4", { ctx, decode: "/bin/sleep 30" }).catch((error: unknown) => error)
    await untilStarted(place, "ffmpeg")
    call.abort()
    expect(isAbortError(await read)).toBe(true)
  })

  test("is cancelled, whatever else failed with it: a file that changed under a call that was stopped", async () => {
    const call = new AbortController()
    const ctx = { ...contextOf(place), signal: call.signal }
    const reopen = async (): Promise<never> => {
      call.abort()
      throw new ToolError("stale", "The file changed under its name while the call was reading it.")
    }
    const read = await decoded("clip.mp4", { ctx, reopen }).catch((error: unknown) => error)
    expect(isAbortError(read)).toBe(true)
    expect(runOnFile()).toBeUndefined()
  })
})
