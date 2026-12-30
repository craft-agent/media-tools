import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { createPrograms } from "./call"
import type { Need } from "./needs"
import { contextOf, fakeBuild, fakeProgram, makePlace, type Place } from "./programs.testing"
import { DECODE_NEED, NEEDS, reportPrograms } from "./report"
import { DEMUXERS } from "./run"

/** A build whose lists hold a WAV's demuxer and lack seven of those the tools need. */
const BUILD = "ffmpeg-7.1.6"
const VERSION = "7.1.6-0+deb13u1"
/** What a tool that reads a WAV needs of each program. */
const WAV: readonly Need[] = [
  { program: "ffprobe", inputProtocols: ["file"], demuxers: ["wav"] },
  { program: "ffmpeg", inputProtocols: ["file"], outputProtocols: ["pipe"], demuxers: ["wav"] },
  { program: "rsvg-convert" },
]

let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => {
  place.remove()
})

const report = (needs?: readonly Need[], directories?: string[]) =>
  reportPrograms(createPrograms(contextOf(place, directories)), needs)

describe("what the tools need of every build", () => {
  test("is to read each kind of file as a local file, and of ffmpeg to give what it decodes and writes", () => {
    expect(NEEDS).toEqual([
      { program: "ffprobe", inputProtocols: ["file"], demuxers: DEMUXERS },
      {
        program: "ffmpeg",
        inputProtocols: ["file"],
        outputProtocols: ["pipe"],
        demuxers: DEMUXERS,
        muxers: ["framecrc", "au", "rawvideo", "webp", "mjpeg"],
        encoders: ["rawvideo", "pcm_s16le", "pcm_f64be", "mjpeg"],
        filters: ["aresample", "scale"],
        decodedCodecs: ["mjpeg", "gif", "webp", "png"],
        options: [
          "copyts",
          "autorotate",
          "enc_time_base",
          "fps_mode|vsync",
          "map_metadata",
          "auto_conversion_filters",
          "bitexact",
        ],
      },
      { program: "rsvg-convert" },
    ])
  })

  test("is of ffmpeg what a decode needs: a line for each frame, as stored, in a time base it is told", () => {
    expect(DECODE_NEED).toEqual({
      program: "ffmpeg",
      outputProtocols: ["pipe"],
      muxers: ["framecrc"],
      encoders: ["rawvideo", "pcm_s16le"],
      options: ["copyts", "autorotate", "enc_time_base", "fps_mode|vsync"],
    })
  })

  test("is the option that turns the frame sync off by either of its names, whichever a build has", async () => {
    for (const build of ["ffmpeg-4.4.2", "ffmpeg-9.1"]) {
      const within = makePlace()
      try {
        fakeBuild(within.bin, "ffmpeg", build)
        const ready = await createPrograms(contextOf(within)).check(DECODE_NEED)
        expect([build, ready.ready]).toEqual([build, true])
      } finally {
        within.remove()
      }
    }
  })
})

describe("what a person is told of the programs", () => {
  test("is that each is missing, and what would mend it, when none is installed", async () => {
    const told = await report()
    expect(told.ok).toBe(false)
    expect(told.programs.map(({ name }) => name)).toEqual(["ffprobe", "ffmpeg", "rsvg-convert"])
    for (const program of told.programs) {
      expect(program).toEqual({
        name: program.name,
        missing: "path",
        lacks: [],
        lacksOfSome: [],
        trouble: `${program.name} is in no directory of PATH that is searched. A person installs it, or names it with the ${program.name.replace("-", "_")}_path setting.`,
      })
    }
  })

  test("is where each was found and its version, when each is there with a build that lacks nothing", async () => {
    const ffprobe = fakeBuild(place.bin, "ffprobe", BUILD)
    const ffmpeg = fakeBuild(place.bin, "ffmpeg", BUILD)
    const rsvg = fakeProgram(place.bin, "rsvg-convert", 'echo "rsvg-convert version 2.60.0"')
    expect(await report(WAV)).toEqual({
      ok: true,
      unsearched: [],
      programs: [
        {
          name: "ffprobe",
          found: { path: ffprobe, file: ffprobe, from: "path" },
          version: VERSION,
          lacks: [],
          lacksOfSome: [],
        },
        {
          name: "ffmpeg",
          found: { path: ffmpeg, file: ffmpeg, from: "path" },
          version: VERSION,
          lacks: [],
          lacksOfSome: [],
        },
        {
          name: "rsvg-convert",
          found: { path: rsvg, file: rsvg, from: "path" },
          version: "2.60.0",
          lacks: [],
          lacksOfSome: [],
        },
      ],
    })
  })

  test("is that a build writes no WebP, where it lacks the encoder, which is no lack", async () => {
    fakeBuild(place.bin, "ffmpeg", "ffmpeg-8.1.2")
    const told = await report([{ program: "ffmpeg", outputProtocols: ["pipe"], muxers: ["mjpeg"] }])
    expect(told.ok).toBe(true)
    expect(told.programs[0]).toMatchObject({
      lacks: [],
      lacksOfSome: [{ lacks: ["encoder libwebp"], without: "It writes no WebP" }],
    })
    expect(told.programs[0]!.trouble).toBeUndefined()
  })

  test("is nothing of a WebP where a build has the encoder", async () => {
    fakeBuild(place.bin, "ffmpeg", "ffmpeg-9.1")
    const [ffmpeg] = (await report([{ program: "ffmpeg", muxers: ["webp"] }])).programs
    expect(ffmpeg).toMatchObject({ lacks: [], lacksOfSome: [] })
  })

  test("is nothing of a WebP of a program that does not answer, whatever it does answer", async () => {
    const lists = 'echo "Encoders:"; echo " ------"'
    const script = `case "$2" in -version) echo "ffmpeg version 9.9.9 Copyright" ;; -encoders) ${lists} ;; *) exit 1 ;; esac`
    fakeProgram(place.bin, "ffmpeg", script)
    const [ffmpeg] = (await report([{ program: "ffmpeg", outputProtocols: ["pipe"] }])).programs
    expect(ffmpeg).toMatchObject({ version: "9.9.9", lacksOfSome: [] })
    expect(ffmpeg!.trouble).toStartWith("ffmpeg was found and did not answer.")
  })

  test("is what a build lacks of what the tools need, by name", async () => {
    fakeBuild(place.bin, "ffprobe", BUILD)
    const told = await report()
    const lacks = ["mp3", "ogg", "apng", "jpeg_pipe", "gif", "webp_pipe", "ico"].map((name) => `demuxer ${name}`)
    expect(told.ok).toBe(false)
    expect(told.programs[0]).toMatchObject({
      name: "ffprobe",
      version: VERSION,
      lacks,
      trouble: `This build of ffprobe (${VERSION}) lacks ${lacks.join(", ")}.`,
    })
  })

  test("is the version of a program that said it and then gave no list", async () => {
    const script =
      'case "$2" in -version) echo "ffprobe version 9.9.9 Copyright" ;; *) echo "no lists here" >&2; exit 1 ;; esac'
    const path = fakeProgram(place.bin, "ffprobe", script)
    const [ffprobe] = (await report(WAV)).programs
    expect(ffprobe).toMatchObject({ name: "ffprobe", found: { path }, version: "9.9.9", lacks: [] })
    expect(ffprobe!.trouble).toStartWith("ffprobe was found and did not answer.")
  })

  test("is the program a setting names, or that the setting names none", async () => {
    const named = fakeProgram(place.root, "my-rsvg", 'echo "rsvg-convert version 2.60.0"')
    const programs = (options: Record<string, string>) =>
      reportPrograms(createPrograms(contextOf(place, [], options)), [{ program: "rsvg-convert" }])
    expect((await programs({ rsvg_convert_path: named })).programs).toEqual([
      {
        name: "rsvg-convert",
        found: { path: named, file: named, from: "setting" },
        version: "2.60.0",
        lacks: [],
        lacksOfSome: [],
      },
    ])
    const trouble = "The rsvg_convert_path setting names no program that can be run."
    expect((await programs({ rsvg_convert_path: join(place.root, "absent") })).programs).toEqual([
      { name: "rsvg-convert", missing: "setting", lacks: [], lacksOfSome: [], trouble },
    ])
  })

  test("names the entries of PATH that were not searched", async () => {
    const inside = join(place.cwd, "node_modules", ".bin")
    mkdirSync(inside, { recursive: true })
    fakeProgram(inside, "rsvg-convert", 'echo "rsvg-convert version 2.60.0"')
    const told = await report([{ program: "rsvg-convert" }], [inside, "bin", place.bin])
    expect(told.unsearched).toEqual([
      { listed: inside, why: "working_directory" },
      { listed: "bin", why: "relative" },
    ])
    expect(told.programs[0]).toMatchObject({ name: "rsvg-convert", lacks: [] })
    expect(told.programs[0]!.found).toBeUndefined()
  })
})
