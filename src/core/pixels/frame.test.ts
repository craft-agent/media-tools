import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { readFileSync, renameSync, utimesSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { ToolError, isAbortError, isToolError } from "../errors"
import { abortError } from "../exec"
import {
  NEWEST,
  OLDEST,
  fixture,
  putBytes,
  recordingPath,
  untilStarted,
  type RecordedBuild,
} from "../file/file.testing"
import { openJudged, type JudgedFile } from "../judged"
import { createPrograms } from "../programs/call"
import { contextOf, fakeBuild, fakeProgram, makePlace, runsOf, type Place } from "../programs/programs.testing"
import { startTimeLimit, type TimeLimit } from "../result"
import type { ToolContext } from "../tool"
import { readFramePixels, type FrameFailed, type FrameKind, type FrameMethod, type FrameRead } from "./frame"
import { FRAMES, expectedFrame, framePicture, framePlanesPath, frameProbePath } from "./pixels.testing"

/** The place a test runs in, with its fakes of the programs. */
let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => place.remove())

/** Takes a new place in the middle of a test, for a read that must find nothing of the one before it. */
function renewPlace(): void {
  place.remove()
  place = makePlace()
}

/** How a frame is read in a test. */
type How = {
  /** The build whose kept ffprobe output is printed. The fakes answer for their build as the newest one does. */
  build?: RecordedBuild
  /** A line of shell in place of printing that output; `false` for no fake of ffprobe. */
  probe?: string | false
  /** A line of shell in place of writing the kept planes; `false` for no fake of ffmpeg. */
  decode?: string | false
  /** The bytes of the file, in place of the kept picture of its name. */
  bytes?: Uint8Array
  /** The size the judged file is said to have. */
  size?: number
  /** The time of last writing the file is given before it is opened. */
  written?: Date
  /** The width and height the picture's own header gives, in place of those of the kept pictures. */
  header?: { width: number; height: number }
  timeoutMs?: number
  ctx?: ToolContext
  /** Opens the file again for a program in place of the file's own way. */
  reopen?: (file: JudgedFile) => ReturnType<JudgedFile["reopen"]>
  /** The time limit the read goes by, in place of the one that was started for it. */
  limit?: (time: TimeLimit) => TimeLimit
}

/** The kind a picture is read as, by the ending of its name. */
const KIND_OF: Readonly<Record<string, FrameKind>> = { jpg: "jpeg", webp: "webp", gif: "gif" }

/** The width and height of every kept picture. */
const KEPT_SIZE = { width: 21, height: 13 }

/** The line of shell that writes a kept file on standard output. */
const printing = (path: string) => `/bin/cat "${path}"`

/** Reads the frame of a picture put into the place: the file judged, then handed on. */
async function read(name: string, how: How = {}): Promise<FrameRead> {
  if (how.probe !== false)
    fakeBuild(place.bin, "ffprobe", NEWEST, how.probe ?? printing(frameProbePath(name, how.build)))
  if (how.decode !== false) fakeBuild(place.bin, "ffmpeg", NEWEST, how.decode ?? printing(framePlanesPath(name)))
  const ctx = how.ctx ?? contextOf(place)
  const time = startTimeLimit(how.timeoutMs ?? 60_000, ctx.signal)
  const path = putBytes(place, name, how.bytes ?? framePicture(name))
  if (how.written !== undefined) utimesSync(path, how.written, how.written)
  const judged = await openJudged(path, ctx)
  const { reopen, size } = how
  const file = {
    ...judged,
    ...(size === undefined ? {} : { size }),
    ...(reopen === undefined ? {} : { reopen: () => reopen(judged) }),
  }
  const programs = createPrograms({ ...ctx, signal: time.signal })
  try {
    const kind = KIND_OF[name.slice(name.lastIndexOf(".") + 1)]!
    const picture = { kind, ...(how.header ?? KEPT_SIZE) }
    return await readFramePixels(file, picture, { programs, time: how.limit?.(time) ?? time })
  } finally {
    time.end()
    await judged.close()
  }
}

/** The runs of a fake in the place that were handed a file. */
function runsOnFile(program: "ffprobe" | "ffmpeg"): string[] {
  return runsOf(place.bin, program).filter((run) => run.includes("/dev/fd/"))
}

/** What a build's ffprobe printed for `jpeg-420.jpg`, with texts of it replaced, as a fake prints it. */
function probing(...changes: (readonly [from: string, to: string])[]): string {
  let text = readFileSync(frameProbePath("jpeg-420.jpg"), "utf8")
  for (const [from, to] of changes) {
    if (!text.includes(from)) throw new Error(`What ffprobe printed holds no ${from}.`)
    text = text.replace(from, to)
  }
  const path = join(place.bin, "probe.json")
  writeFileSync(path, text)
  return printing(path)
}

/** Puts a fake ffmpeg into the place that leaves a line out of its answer to one question of its build. */
function lackingBuild(question: "-h" | "-codecs", left: string): void {
  fakeBuild(place.bin, "ffmpeg", NEWEST, printing(framePlanesPath("jpeg-420.jpg")))
  const real = join(place.bin, "ffmpeg.real")
  renameSync(join(place.bin, "ffmpeg"), real)
  fakeProgram(
    place.bin,
    "ffmpeg",
    `case "$2" in ${question}) "${real}" "$@" | /usr/bin/grep -v -e "${left}" ;; *) exec "${real}" "$@" ;; esac`,
  )
}

/** The color of a layout halved along both sides, in each range. */
const FULL_HALVED = { across: 2, down: 2, range: "full", matrix: "bt601" } as const
const LIMITED_HALVED = { across: 2, down: 2, range: "limited", matrix: "bt601" } as const

/** How the pixels of each kept picture are made. */
const METHODS: Readonly<Record<string, FrameMethod>> = {
  "gif-clear.gif": { layout: "bgra" },
  "gif-part-clear.gif": { layout: "bgra" },
  "gif-part.gif": { layout: "bgra" },
  "gif.gif": { layout: "bgra" },
  "jpeg-420.jpg": { layout: "yuvj420p", color: FULL_HALVED },
  "jpeg-422.jpg": { layout: "yuvj422p", color: { across: 2, down: 1, range: "full", matrix: "bt601" } },
  "jpeg-444.jpg": { layout: "yuvj444p", color: { across: 1, down: 1, range: "full", matrix: "bt601" } },
  "jpeg-cmyk.jpg": { layout: "gbrap" },
  "jpeg-gray.jpg": { layout: "gray" },
  "jpeg-turned.jpg": { layout: "yuvj420p", color: FULL_HALVED },
  "webp-lossless-alpha.webp": { layout: "argb" },
  "webp-lossless.webp": { layout: "argb" },
  "webp-lossy-alpha.webp": { layout: "yuva420p", color: LIMITED_HALVED },
  "webp-lossy.webp": { layout: "yuv420p", color: LIMITED_HALVED },
}

describe("the first frame of a picture", () => {
  test("is held for every kept picture", () => {
    expect(Object.keys(METHODS).sort()).toEqual(FRAMES)
    expect(FRAMES).toHaveLength(14)
  })

  for (const build of [OLDEST, NEWEST] as const) {
    for (const [name, method] of Object.entries(METHODS)) {
      test(`gives the pixels of ${name} by what ${build} says of it`, async () => {
        expect(await read(name, { build })).toEqual({
          pixels: { ...KEPT_SIZE, data: expectedFrame(name), method },
          reported: [],
        })
      })
    }
  }

  test("is one run of ffmpeg, which writes the first frame as it is stored in its decoder's layout", async () => {
    const runs = [
      ["jpeg-420.jpg", "jpeg_pipe", "yuvj420p"],
      ["webp-lossy.webp", "webp_pipe", "yuv420p"],
      ["gif.gif", "gif", "bgra"],
    ] as const
    for (const [name, demuxer, layout] of runs) {
      renewPlace()
      await read(name)
      expect(runsOnFile("ffmpeg")).toEqual([
        `-nostdin -hide_banner -loglevel error -filter_threads 4 -filter_complex_threads 4 -noauto_conversion_filters -noautorotate -err_detect explode -threads 4 -protocol_whitelist file -f ${demuxer} -i /dev/fd/3 -map 0:v:0 -frames:v 1 -pix_fmt ${layout} -threads 4 -c:v rawvideo -f rawvideo -`,
      ])
    }
  })

  test("is read of the first stream that is a picture, where another stream comes first", async () => {
    const sound = '{ "index": 0, "codec_type": "audio", "codec_name": "aac" }'
    const probe = probing(['"streams": [', `"streams": [${sound},`])
    expect(await read("jpeg-420.jpg", { probe })).toEqual({
      pixels: { ...KEPT_SIZE, data: expectedFrame("jpeg-420.jpg"), method: METHODS["jpeg-420.jpg"]! },
      reported: [],
    })
  })
})

describe("a frame that was not read, for a program that was not run", () => {
  const missing = (program: "ffprobe" | "ffmpeg") => ({
    reported: [],
    notRun: {
      reason: "program_missing" as const,
      program,
      detail: `${program} is in no directory of PATH that is searched. A person installs it, or names it with the ${program}_path setting.`,
    },
  })

  test("names ffprobe where it is in no searched directory", async () => {
    expect(await read("jpeg-420.jpg", { probe: false })).toEqual(missing("ffprobe"))
  })

  test("names ffmpeg where ffprobe alone is there, which did read the header", async () => {
    expect(await read("jpeg-420.jpg", { decode: false })).toEqual(missing("ffmpeg"))
    expect(runsOnFile("ffprobe")).toHaveLength(1)
  })

  test("names the option the build of ffmpeg lacks, and does not run it on the file", async () => {
    lackingBuild("-h", "auto_conversion_filters")
    expect(await read("jpeg-420.jpg", { decode: false })).toEqual({
      reported: [],
      notRun: {
        reason: "build_lacks",
        program: "ffmpeg",
        lacks: ["option auto_conversion_filters"],
        detail: "This build of ffmpeg (9.1) lacks option auto_conversion_filters.",
      },
    })
    expect(runsOnFile("ffmpeg")).toEqual([])
  })

  test("names the decoder of the picture's codec where the build holds none", async () => {
    for (const [name, codec] of [
      ["jpeg-420.jpg", "mjpeg"],
      ["webp-lossy.webp", "webp"],
      ["gif.gif", "gif"],
    ] as const) {
      renewPlace()
      lackingBuild("-codecs", ` ${codec} `)
      expect(await read(name, { decode: false })).toEqual({
        reported: [],
        notRun: {
          reason: "build_lacks",
          program: "ffmpeg",
          lacks: [`decoder for codec ${codec}`],
          detail: `This build of ffmpeg (9.1) lacks decoder for codec ${codec}.`,
        },
      })
      expect(runsOnFile("ffmpeg")).toEqual([])
    }
  })
})

describe("a frame that was tried and gave no pixels", () => {
  const ofProbe = (reason: FrameFailed["reason"], detail: string) => ({ reason, program: "ffprobe" as const, detail })
  const ofDecoder = (reason: FrameFailed["reason"], detail: string) => ({ reason, program: "ffmpeg" as const, detail })
  const ONE_FRAME = "the 427 bytes one frame of the layout yuvj420p takes at 21 by 13 pixels"

  test("is of no picture where ffprobe gives a stream no size, and carries what it said", async () => {
    for (const build of [OLDEST, NEWEST] as const) {
      renewPlace()
      const probe = `${printing(recordingPath("animated.webp", build))}; ${printing(recordingPath("animated.webp", build, "err"))} >&2`
      expect(await read("animated.webp", { probe, decode: "exit 1", bytes: fixture("animated.webp") })).toEqual({
        reported: ["[webp @ 0x*] image data not found"],
        failed: ofProbe("no_frame", "ffprobe names no picture in the file: no stream of it has a size and a layout."),
      })
      expect(runsOnFile("ffmpeg")).toEqual([])
    }
  })

  test("is of a layout that is not on the list", async () => {
    const got = await read("jpeg-420.jpg", { probe: probing(["yuvj420p", "yuvj440p"]) })
    expect([got.reported, got.failed, got.pixels, got.notRun]).toEqual([
      [],
      ofProbe("unknown_layout", "ffprobe names the layout yuvj440p, which is none the package makes pixels of."),
      undefined,
      undefined,
    ])
    expect(runsOnFile("ffmpeg")).toEqual([])
  })

  test("says that ffprobe ended with its exit, and starts no ffmpeg", async () => {
    const got = await read("jpeg-420.jpg", { probe: "exit 1" })
    expect([got.reported, got.failed, got.notRun]).toEqual([
      [],
      ofProbe("program_failed", "ffprobe ended with exit 1."),
      undefined,
    ])
    expect(runsOnFile("ffmpeg")).toEqual([])
  })

  test("says that ffprobe printed no header, and starts no ffmpeg", async () => {
    expect(await read("jpeg-420.jpg", { probe: "echo nonsense" })).toEqual({
      reported: [],
      failed: ofProbe("unreadable_output", "ffprobe printed no header that can be read."),
    })
    expect(runsOnFile("ffmpeg")).toEqual([])
  })

  test("gives no pixels of a whole frame where ffmpeg then ended with an exit", async () => {
    const decode = `${printing(framePlanesPath("jpeg-420.jpg"))}; exit 3`
    expect(await read("jpeg-420.jpg", { decode })).toEqual({
      reported: [],
      failed: ofDecoder("program_failed", "ffmpeg ended with exit 3."),
    })
  })

  test("gives ffmpeg's exit after what both programs said", async () => {
    const probe = `${printing(frameProbePath("jpeg-420.jpg"))}; echo "a header" >&2`
    const got = await read("jpeg-420.jpg", { probe, decode: 'echo "a word" >&2; exit 1' })
    expect([got.reported, got.failed, got.pixels]).toEqual([
      ["a header", "a word"],
      ofDecoder("program_failed", "ffmpeg ended with exit 1."),
      undefined,
    ])
  })

  test("says which signal stopped ffmpeg", async () => {
    const got = await read("jpeg-420.jpg", { decode: "kill -SEGV $$" })
    expect(got.failed).toEqual(ofDecoder("program_failed", "ffmpeg was stopped by SIGSEGV."))
  })

  test("says how much of a frame an ffmpeg that ended well wrote", async () => {
    const got = await read("jpeg-420.jpg", { decode: `/usr/bin/head -c 100 "${framePlanesPath("jpeg-420.jpg")}"` })
    expect([got.failed, got.pixels]).toEqual([
      ofDecoder("unreadable_output", `ffmpeg ended well with 100 of ${ONE_FRAME}.`),
      undefined,
    ])
  })

  test("says that ffmpeg wrote more than one frame", async () => {
    const planes = framePlanesPath("jpeg-420.jpg")
    const got = await read("jpeg-420.jpg", { decode: `/bin/cat "${planes}" "${planes}"` })
    expect([got.failed, got.pixels]).toEqual([
      ofDecoder("unreadable_output", `ffmpeg wrote more than ${ONE_FRAME}.`),
      undefined,
    ])
  })

  test("says that ffmpeg printed past the bound on its error output, which is no frame too long", async () => {
    const got = await read("jpeg-420.jpg", { decode: "/usr/bin/head -c 9000000 /dev/zero >&2" })
    expect(got.failed).toEqual(ofDecoder("program_failed", "ffmpeg printed more than 8 MiB."))
  })

  test("throws what is no failure of the program", async () => {
    let opens = 0
    const reopen = async (file: JudgedFile) => {
      if (++opens > 1) throw new ToolError("stale", "The file changed under its name.")
      return file.reopen()
    }
    const thrown = await read("jpeg-420.jpg", { reopen }).catch((error: unknown) => error)
    expect(isToolError(thrown) && thrown.code).toBe("stale")
  })
})

describe("a picture past the limits", () => {
  const refusal = (error: unknown) => (isToolError(error) ? [error.code, error.details] : error)

  test("is refused by its file's size before any program is asked anything", async () => {
    const thrown = await read("jpeg-420.jpg", { size: 268_435_457 }).catch((error: unknown) => error)
    expect(refusal(thrown)).toEqual(["invalid_argument", { limit_bytes: 268_435_456 }])
    expect([runsOf(place.bin, "ffprobe"), runsOf(place.bin, "ffmpeg")]).toEqual([[], []])
  })

  test("is refused by the side its own header gives before any program is asked anything", async () => {
    const header = { width: 32_768, height: 13 }
    const thrown = await read("jpeg-420.jpg", { header }).catch((error: unknown) => error)
    expect(refusal(thrown)).toEqual(["invalid_argument", { limit_side: 32_767 }])
    expect([runsOf(place.bin, "ffprobe"), runsOf(place.bin, "ffmpeg")]).toEqual([[], []])
  })

  test("is refused by the pixels its own header gives before any program is asked anything", async () => {
    const header = { width: 8_000, height: 6_001 }
    const thrown = await read("jpeg-420.jpg", { header }).catch((error: unknown) => error)
    expect(refusal(thrown)).toEqual(["invalid_argument", { limit_pixels: 48_000_000 }])
    expect([runsOf(place.bin, "ffprobe"), runsOf(place.bin, "ffmpeg")]).toEqual([[], []])
  })
})

describe("a picture ffprobe gives another size than its own header does", () => {
  const differs = (said: string) => ({
    reported: [],
    failed: {
      reason: "size_differs" as const,
      program: "ffprobe" as const,
      detail: `ffprobe gives a picture of ${said} pixels, and the file's own header one of 21 by 13.`,
    },
  })

  test("gives no pixels, and starts no ffmpeg", async () => {
    const probe = probing(['"width": 21', '"width": 32768'])
    expect(await read("jpeg-420.jpg", { probe })).toEqual(differs("32768 by 13"))
    expect(runsOnFile("ffmpeg")).toEqual([])
  })

  test("gives none where its sides are the header's the other way round, whose frame takes as many bytes", async () => {
    const probe = probing(['"width": 21', '"width": 13'], ['"height": 13', '"height": 21'])
    expect(await read("jpeg-420.jpg", { probe })).toEqual(differs("13 by 21"))
    expect(runsOnFile("ffmpeg")).toEqual([])
  })
})

describe("a file that is written while it is read", () => {
  /** What a read threw, as its code and its sentence. */
  const thrownBy = (reading: Promise<unknown>) =>
    reading.then(
      () => undefined,
      (error: unknown) => (isToolError(error) ? [error.code, error.message] : error),
    )
  const STALE = ["stale", "The file was written while the call was reading it."]

  /** The time of last writing the picture is given before it is read, as a time and as `touch` takes one. */
  const WRITTEN = new Date("2030-01-01T00:00:00Z")
  const SAME_TIME = "TZ=UTC /usr/bin/touch -m -t 203001010000.00"
  const OTHER_TIME = "TZ=UTC /usr/bin/touch -m -t 203001010000.01"

  // Each case changes one of the two things that tell a writing, and leaves the other as it was.
  test.each([
    ["its length alone changes", (path: string) => `printf x >> "${path}"; ${SAME_TIME} "${path}"`],
    ["the time of its last writing alone changes", (path: string) => `${OTHER_TIME} "${path}"`],
  ])("is stale where %s while ffmpeg runs", async (_, writing) => {
    const path = join(place.cwd, "jpeg-420.jpg")
    const decode = `${writing(path)}; ${printing(framePlanesPath("jpeg-420.jpg"))}`
    expect(await thrownBy(read("jpeg-420.jpg", { decode, written: WRITTEN }))).toEqual(STALE)
    expect(runsOnFile("ffmpeg")).toHaveLength(1)
  })

  test("is read where a run leaves its length and that time as they were", async () => {
    const path = join(place.cwd, "jpeg-420.jpg")
    const decode = `${SAME_TIME} "${path}"; ${printing(framePlanesPath("jpeg-420.jpg"))}`
    const got = await read("jpeg-420.jpg", { decode, written: WRITTEN })
    expect(got.pixels?.data).toEqual(expectedFrame("jpeg-420.jpg"))
  })

  test("is stale where it is another length than when it was opened, before any program is asked anything", async () => {
    const size = framePicture("jpeg-420.jpg").length - 1
    expect(await thrownBy(read("jpeg-420.jpg", { size }))).toEqual(STALE)
    expect([runsOf(place.bin, "ffprobe"), runsOf(place.bin, "ffmpeg")]).toEqual([[], []])
  })
})

describe("a read that is stopped", () => {
  const late = (seconds: number) => ({
    reason: "time_limit" as const,
    program: "ffmpeg" as const,
    detail: `The call's time of ${seconds} seconds passed before ffmpeg had decoded the frame.`,
  })

  test("starts nothing on the file where the time had passed before it", async () => {
    const got = await read("jpeg-420.jpg", { timeoutMs: 0 })
    expect(got).toMatchObject({ reported: [], notRun: { reason: "time_limit", program: "ffprobe" } })
    expect([got.pixels, got.failed, runsOnFile("ffprobe"), runsOnFile("ffmpeg")]).toEqual([
      undefined,
      undefined,
      [],
      [],
    ])
  })

  test("starts no ffmpeg where the time passes once the header is read", async () => {
    const limit = (time: TimeLimit) => ({ ...time, passed: () => runsOnFile("ffprobe").length > 0 })
    expect(await read("jpeg-420.jpg", { limit })).toEqual({ reported: [], notRun: late(60) })
    expect(runsOf(place.bin, "ffmpeg")).toEqual([])
  })

  test("is not run where the time passes while ffmpeg runs", async () => {
    // A run is given what is left of the call's time: a second, once the header is read, whatever the machine.
    const limit = (time: TimeLimit) => ({
      ...time,
      left: () => (runsOnFile("ffprobe").length > 0 ? 1000 : time.left()),
    })
    const started = performance.now()
    const got = await read("jpeg-420.jpg", { decode: "/bin/sleep 30", limit })
    expect(performance.now() - started).toBeLessThan(10_000)
    expect(got).toEqual({ reported: [], notRun: late(60) })
    expect(runsOnFile("ffmpeg")).toHaveLength(1)
  })

  test.each<[program: "ffprobe" | "ffmpeg", end: string, how: How, decodes: number]>([
    ["ffprobe", "ended well", {}, 0],
    ["ffprobe", "failed", { probe: "exit 1" }, 0],
    ["ffmpeg", "ended well", {}, 1],
    ["ffmpeg", "failed", { decode: "exit 3" }, 1],
  ])("is cancelled where the call was cancelled once %s ran, which %s", async (program, _, how, decodes) => {
    const call = new AbortController()
    call.abort()
    const limit = (time: TimeLimit) => ({
      ...time,
      live: () => {
        if (runsOnFile(program).length > 0) throw abortError(call.signal)
      },
    })
    const thrown = await read("jpeg-420.jpg", { ...how, limit }).catch((error: unknown) => error)
    expect(isAbortError(thrown)).toBe(true)
    expect(runsOnFile("ffmpeg")).toHaveLength(decodes)
  })

  test("is cancelled with its call once ffmpeg runs", async () => {
    const call = new AbortController()
    const ctx = { ...contextOf(place), signal: call.signal }
    const got = read("jpeg-420.jpg", { ctx, decode: "/bin/sleep 30" }).catch((error: unknown) => error)
    await untilStarted(place, "ffmpeg")
    call.abort()
    expect(isAbortError(await got)).toBe(true)
  })
})
