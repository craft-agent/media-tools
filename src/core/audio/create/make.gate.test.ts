import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test"
import { truncateSync } from "node:fs"
import { gateRefusal } from "../../../entry/gate"
import { bytesOf, le, putBytes } from "../../file/file.testing"
import { PNG_START } from "../../file/picture/picture.testing"
import { runsOf } from "../../programs/programs.testing"
import { MAX_WRITTEN_SAMPLES } from "../../samples/limits"
import { format, wavFixture } from "../../samples/samples.testing"
import type { ToolContext } from "../../tool"
import { audioCreate } from "../create"
import { fakeFfmpeg, fakeProbe, putFlac, putWav } from "../read.testing"
import { leaveOut, type Without } from "./builds.testing"
import { folders, makeCreatePlace, refusal, type CreatePlace } from "./create.testing"
import * as make from "./make"

/** The place a test runs in, with no program on its `PATH` unless a test puts one. */
let place: CreatePlace

beforeEach(() => {
  place = makeCreatePlace()
})

afterEach(() => {
  mock.restore()
  place.remove()
})

/** What the gate refuses a call with, or nothing where it may go on. */
const gated = (args: Record<string, unknown>, ctx: ToolContext = place.ctx()) =>
  gateRefusal(audioCreate, { format: "wav", stored: "floating", ...args }, ctx)

/** A WAV the package reads itself. */
const put = () => putWav(place, [0.5, -0.5])

/** What a call is refused with for which a program is missing. */
const missing = (program: string) => ({ code: "not_found", details: { reason: "program_missing", program } })

/** What a refusal says of a program that is nowhere. */
const nowhere = (program: "ffmpeg" | "ffprobe") =>
  `${program} is in no directory of PATH that is searched. A person installs it, or names it with the ${program}_path setting.`

/** The runs of a program on a file. */
const onFiles = (program: string) => runsOf(place.bin, program).filter((run) => run.includes("/dev/fd/"))

/**
 * A WAV whose header gives so many samples of one byte over so many channels, in a file that holds them all without
 * taking their room.
 */
function putLong(samples: number, channels = 2): string {
  // A chunk of an odd length is followed by a byte of padding.
  const data = samples + (samples % 2)
  const head = bytesOf("RIFF", le(data + 36, 4), "WAVE", format(channels, 8000, 8), "data", le(samples, 4))
  const path = putBytes(place, "long.wav", head)
  truncateSync(path, head.length + data)
  return path
}

describe("a call that cannot run is refused before anyone is asked", () => {
  test("for operations that cannot be executed", async () => {
    expect(await gated({ path: "none.wav", operations: [{ op: "gain" }] })).toMatchObject({
      code: "invalid_argument",
      message: "Operation 1 (gain) needs `decibels`.",
    })
  })

  test("for an encoding that cannot be executed", async () => {
    expect(await gated({ path: "none.wav", stored: "whole" })).toMatchObject({
      code: "invalid_argument",
      details: { argument: "bits" },
    })
  })

  test("for no output directory", async () => {
    expect(await gated({ path: put() }, place.ctx({ options: {} }))).toMatchObject({
      code: "internal_error",
      message: "Writing a file requires the output directory, as an absolute path.",
    })
  })

  test("for an output directory that does not qualify", async () => {
    const ctx = place.ctx({ options: { output_dir: place.root } })
    expect(await gated({ path: put() }, ctx)).toMatchObject({
      code: "forbidden",
      details: { setting: "output_dir", reason: "home" },
    })
  })

  test("for a FLAC with ffmpeg missing, running no program on the file", async () => {
    fakeProbe(place)
    expect(await gated({ path: putFlac(place) })).toMatchObject(missing("ffmpeg"))
    expect(onFiles("ffprobe")).toEqual([])
    expect(folders(place)).toEqual([])
  })

  test("for two FLACs of which both take the program that is missing, naming no operation", async () => {
    const path = putFlac(place)
    const error = await gated({ path, operations: [{ op: "append", path }] })
    expect(error).toMatchObject({ code: "not_found", message: nowhere("ffprobe") })
    expect(error!.details).toStrictEqual({ reason: "program_missing", program: "ffprobe" })
  })

  test("for a WAV of a coding the package does not read", async () => {
    const path = putBytes(place, "alaw.wav", wavFixture("alaw.wav"))
    expect(await gated({ path })).toMatchObject(missing("ffprobe"))
  })
})

/** A sound the gate refuses: how a call asks for it, and what its refusal says of the sound itself. */
type Refused = {
  asked: () => { path: string; stream?: number }
  code: string
  message: string
  details?: Record<string, unknown>
}

/** Each kind of refusal a sound can be met with before anyone is asked. */
const REFUSED: [said: string, refused: Refused][] = [
  [
    "a URL",
    {
      asked: () => ({ path: "https://example.com/sound.wav" }),
      code: "invalid_argument",
      message: "A file is named by a path, never a URL.",
    },
  ],
  [
    "a file that is not there",
    { asked: () => ({ path: "none.wav" }), code: "not_found", message: "No file is at the path." },
  ],
  [
    "a file that holds no sound",
    {
      asked: () => ({ path: putBytes(place, "picture.wav", PNG_START) }),
      code: "invalid_argument",
      message:
        "The file is PNG, and a sound is written from WAV, FLAC, MP3, AAC in ADTS, Ogg, MP4, QuickTime, Matroska or WebM alone.",
      details: { kind: "png" },
    },
  ],
  [
    "a WAV of no sample",
    {
      asked: () => ({ path: putWav(place, [], {}, "empty.wav") }),
      code: "invalid_argument",
      message: "The sound holds no sample, so there is nothing to write.",
    },
  ],
  [
    "a stream a WAV does not have",
    {
      asked: () => ({ path: put(), stream: 1 }),
      code: "invalid_argument",
      message: "Stream 1 of the file is no sound stream: its one sound stream is at 0.",
      details: { streams: [0] },
    },
  ],
  [
    "a WAV of more samples than a tool holds",
    {
      asked: () => ({ path: putLong(MAX_WRITTEN_SAMPLES + 2) }),
      code: "invalid_argument",
      message: "The sound holds more than 400,000,000 samples over its channels, the most a tool writes.",
      details: { limit_samples: MAX_WRITTEN_SAMPLES },
    },
  ],
  [
    "a WAV of one sample more than a tool holds",
    {
      asked: () => ({ path: putLong(MAX_WRITTEN_SAMPLES + 1, 1) }),
      code: "invalid_argument",
      message: "The sound holds more than 400,000,000 samples over its channels, the most a tool writes.",
      details: { limit_samples: MAX_WRITTEN_SAMPLES },
    },
  ],
  [
    "a FLAC with no program",
    {
      asked: () => ({ path: putFlac(place) }),
      code: "not_found",
      message: nowhere("ffprobe"),
      details: { reason: "program_missing", program: "ffprobe" },
    },
  ],
  [
    "a FLAC with ffprobe alone",
    {
      asked: () => {
        fakeProbe(place)
        return { path: putFlac(place) }
      },
      code: "not_found",
      message: nowhere("ffmpeg"),
      details: { reason: "program_missing", program: "ffmpeg" },
    },
  ],
  [
    "a FLAC under a build without a muxer",
    {
      asked: () => {
        fakeProbe(place)
        fakeFfmpeg(place, "exit 1")
        leaveOut(place.bin, { program: "ffmpeg", list: "muxers", name: "au" })
        return { path: putFlac(place) }
      },
      code: "not_found",
      message: "This build of ffmpeg (9.1) lacks muxer au.",
      details: { reason: "build_lacks", program: "ffmpeg", lacks: ["muxer au"] },
    },
  ],
]

describe("a sound the gate refuses, and nothing is executed", () => {
  test.each(REFUSED)("is said bare for the call's own sound: %s", async (_, { asked, code, message, details }) => {
    const executed = spyOn(make, "createAudio")
    const error = await refusal(place, asked())
    expect(error).toMatchObject({ code, message })
    expect((error as { details?: unknown }).details).toStrictEqual(details)
    expect(executed).not.toHaveBeenCalled()
    expect(folders(place)).toEqual([])
  })

  test.each(REFUSED)("says which operation joins it: %s", async (_, { asked, code, message, details }) => {
    const executed = spyOn(make, "createAudio")
    const operations = [{ op: "reverse" }, { op: "append", ...asked() }]
    const error = await refusal(place, { path: put(), operations })
    expect(error).toMatchObject({ code, message: `Operation 2 (append): ${message}` })
    expect((error as { details?: unknown }).details).toStrictEqual({ operation: 2, ...details })
    expect(executed).not.toHaveBeenCalled()
    expect(folders(place)).toEqual([])
  })
})

/** Each thing the gate asks of a build for a FLAC, as a build that lacks it is made, and how it is named. */
const ASKED: [said: string, without: Without, lacks: string][] = [
  ["ffprobe without the demuxer", { program: "ffprobe", list: "demuxers", name: "flac" }, "demuxer flac"],
  [
    "ffprobe without the protocol to read by",
    { program: "ffprobe", list: "protocols", name: "file", part: "Input" },
    "input protocol file",
  ],
  ["ffmpeg without the demuxer", { program: "ffmpeg", list: "demuxers", name: "flac" }, "demuxer flac"],
  [
    "ffmpeg without the protocol to read by",
    { program: "ffmpeg", list: "protocols", name: "file", part: "Input" },
    "input protocol file",
  ],
  [
    "ffmpeg without the protocol to write by",
    { program: "ffmpeg", list: "protocols", name: "pipe", part: "Output" },
    "output protocol pipe",
  ],
  ["ffmpeg without the muxer", { program: "ffmpeg", list: "muxers", name: "au" }, "muxer au"],
  ["ffmpeg without the encoder", { program: "ffmpeg", list: "encoders", name: "pcm_f64be" }, "encoder pcm_f64be"],
  ["ffmpeg without the filter", { program: "ffmpeg", list: "filters", name: "aresample" }, "filter aresample"],
  ["ffmpeg without the option", { program: "ffmpeg", list: "options", name: "map_metadata" }, "option map_metadata"],
]

describe("a build that lacks what reading a sound needs is refused by the gate", () => {
  test.each(ASKED)("%s", async (_, without, lacks) => {
    fakeProbe(place)
    fakeFfmpeg(place, "exit 1")
    leaveOut(place.bin, without)
    const error = await gated({ path: putFlac(place) })
    expect(error).toMatchObject({ code: "not_found" })
    expect(error!.details).toStrictEqual({ reason: "build_lacks", program: without.program, lacks: [lacks] })
    expect([...onFiles("ffprobe"), ...onFiles("ffmpeg")]).toEqual([])
  })
})

/** The bytes of one frame of an MP3, of 32 kilobits and 48,000 samples a second, which ends where its file does. */
const MP3_FRAME = bytesOf([0xff, 0xfb, 0x14, 0x00], new Array<number>(92).fill(0))

describe("a call of two kinds of sound, under an ffprobe that reads one of them alone", () => {
  /** What the refusal says of the MP3 itself. */
  const lacking = "This build of ffprobe (9.1) lacks demuxer mp3."
  const details = { reason: "build_lacks", program: "ffprobe", lacks: ["demuxer mp3"] }

  beforeEach(() => {
    fakeProbe(place)
    fakeFfmpeg(place, "exit 1")
    leaveOut(place.bin, { program: "ffprobe", list: "demuxers", name: "mp3" })
  })

  test.each<[said: string, own: () => string, joined: () => string, message: string, told: object]>([
    [
      "with the operation where the other one is joined",
      () => putFlac(place),
      () => putBytes(place, "sound.mp3", MP3_FRAME),
      `Operation 1 (append): ${lacking}`,
      { operation: 1, ...details },
    ],
    [
      "bare where the other one is the call's own",
      () => putBytes(place, "sound.mp3", MP3_FRAME),
      () => putFlac(place),
      lacking,
      details,
    ],
  ])("is refused for what it lacks, %s", async (_, own, joined, message, told) => {
    const executed = spyOn(make, "createAudio")
    const error = await refusal(place, { path: own(), operations: [{ op: "append", path: joined() }] })
    expect(error).toMatchObject({ code: "not_found", message })
    expect((error as { details: unknown }).details).toStrictEqual(told)
    expect(executed).not.toHaveBeenCalled()
  })
})

describe("a call that can run goes on", () => {
  test("for a WAV with nothing installed, and writes nothing", async () => {
    expect(await gated({ path: put(), operations: [{ op: "append", path: "built.wav" }] })).toBeUndefined()
    expect(folders(place)).toEqual([])
  })

  test("for a FLAC with both programs, neither of which is run on the file", async () => {
    fakeProbe(place)
    fakeFfmpeg(place, "exit 1")
    expect(await gated({ path: putFlac(place) })).toBeUndefined()
    expect([...onFiles("ffprobe"), ...onFiles("ffmpeg")]).toEqual([])
  })

  test.each([1, 2])("for a WAV as long as a tool holds, of %d channels", async (channels) => {
    expect(await gated({ path: putLong(MAX_WRITTEN_SAMPLES, channels) })).toBeUndefined()
  })
})
