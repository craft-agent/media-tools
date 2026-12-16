import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { join } from "node:path"
import { isAbortError } from "../errors"
import { createPrograms } from "./call"
import { contextOf, fakeBuild, fakeProgram, makePlace, runsOf, type Place } from "./programs.testing"

const OLD = "ffmpeg-4.4.2"
const NEW = "ffmpeg-8.1.2"
const NEWEST = "ffmpeg-9.1"

let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => {
  place.remove()
})

describe("whether a program is ready", () => {
  test("a program that is found and holds what is needed is ready, with its version", async () => {
    const path = fakeBuild(place.bin, "ffmpeg", NEW)
    const programs = createPrograms(contextOf(place))
    expect(await programs.check({ program: "ffmpeg", encoders: ["png", "aac"], inputProtocols: ["file"] })).toEqual({
      ready: true,
      program: { name: "ffmpeg", path, file: path, from: "path" },
      version: "8.1.2",
    })
  })

  test("a program that lists nothing is ready once it says its version", async () => {
    const path = fakeProgram(place.bin, "rsvg-convert", 'echo "rsvg-convert version 2.60.0"')
    expect(await createPrograms(contextOf(place)).check({ program: "rsvg-convert" })).toEqual({
      ready: true,
      program: { name: "rsvg-convert", path, file: path, from: "path" },
      version: "2.60.0",
    })
  })

  test("a program that is not on PATH is missing there", async () => {
    expect(await createPrograms(contextOf(place)).check({ program: "ffprobe" })).toEqual({
      ready: false,
      reason: "program_missing",
      program: "ffprobe",
      missing: "path",
    })
  })

  test("a setting that names no program is missing by the setting", async () => {
    fakeBuild(place.bin, "ffmpeg", NEW)
    const ctx = contextOf(place, [place.bin], { ffmpeg_path: join(place.root, "absent") })
    expect(await createPrograms(ctx).check({ program: "ffmpeg" })).toEqual({
      ready: false,
      reason: "program_missing",
      program: "ffmpeg",
      missing: "setting",
    })
  })

  test("a program that is there and does not answer is missing, with why", async () => {
    const runs = join(place.bin, "ffmpeg.runs")
    fakeProgram(place.bin, "ffmpeg", `echo "$*" >> "${runs}"; echo 'Illegal instruction' >&2; exit 132`)
    expect(await createPrograms(contextOf(place)).check({ program: "ffmpeg", filters: ["scale"] })).toEqual({
      ready: false,
      reason: "program_missing",
      program: "ffmpeg",
      missing: "no_answer",
      detail: "ffmpeg failed (exit 132): Illegal instruction",
    })
    // No list is asked of a program that did not say its version.
    expect(runsOf(place.bin, "ffmpeg")).toEqual(["-hide_banner -version"])
  })
})

describe("what a build lacks", () => {
  test("is named by kind and name, in the order it was needed", async () => {
    fakeBuild(place.bin, "ffmpeg", NEW)
    const need = {
      program: "ffmpeg",
      encoders: ["libwebp", "png"],
      filters: ["scale", "subtitles", "drawtext"],
      muxers: ["webp"],
    } as const
    expect(await createPrograms(contextOf(place)).check(need)).toEqual({
      ready: false,
      reason: "build_lacks",
      program: "ffmpeg",
      version: "8.1.2",
      lacks: ["encoder libwebp", "filter subtitles", "filter drawtext"],
    })
  })

  test("is a codec it does not decode, by the name a header gives the codec, and an option it does not take", async () => {
    fakeBuild(place.bin, "ffmpeg", NEWEST)
    const programs = createPrograms(contextOf(place))
    const decoded = { program: "ffmpeg", decodedCodecs: ["h264", "amr_nb", "aac"], options: ["fps_mode"] } as const
    expect((await programs.check(decoded)).ready).toBe(true)
    expect(
      await programs.check({ program: "ffmpeg", decodedCodecs: ["a64_multi", "h264", "prores"], options: ["vsync"] }),
    ).toEqual({
      ready: false,
      reason: "build_lacks",
      program: "ffmpeg",
      version: "9.1",
      lacks: ["decoder for codec a64_multi", "decoder for codec prores", "option vsync"],
    })
    // Each list was asked for once, whatever was asked of it.
    expect(runsOf(place.bin, "ffmpeg").sort()).toEqual(
      ["-hide_banner -codecs", "-hide_banner -h long", "-hide_banner -version"].sort(),
    )
  })

  test("is not a name with alternatives of which the build holds one, and is all of them where it holds none", async () => {
    fakeBuild(place.bin, "ffmpeg", OLD)
    const programs = createPrograms(contextOf(place))
    expect((await programs.check({ program: "ffmpeg", options: ["fps_mode|vsync"] })).ready).toBe(true)
    expect((await programs.check({ program: "ffmpeg", encoders: ["libwebp|png"] })).ready).toBe(true)
    expect(await programs.check({ program: "ffmpeg", options: ["fps_mode|sync_off", "vsync"] })).toMatchObject({
      reason: "build_lacks",
      lacks: ["option fps_mode or sync_off"],
    })
  })

  test("is the older name of an option under a newer build, and the newer under an older", async () => {
    fakeBuild(place.bin, "ffmpeg", OLD)
    const programs = createPrograms(contextOf(place))
    expect((await programs.check({ program: "ffmpeg", options: ["vsync"] })).ready).toBe(true)
    expect(await programs.check({ program: "ffmpeg", options: ["fps_mode"] })).toMatchObject({
      reason: "build_lacks",
      lacks: ["option fps_mode"],
    })
  })

  test("is nothing for another build of the same program", async () => {
    fakeBuild(place.bin, "ffmpeg", OLD)
    const need = { program: "ffmpeg", encoders: ["libwebp"], filters: ["subtitles", "drawtext"] } as const
    expect((await createPrograms(contextOf(place)).check(need)).ready).toBe(true)
  })

  test("tells a protocol for an input from one for an output", async () => {
    fakeBuild(place.bin, "ffmpeg", OLD)
    const programs = createPrograms(contextOf(place))
    expect(
      (await programs.check({ program: "ffmpeg", inputProtocols: ["file"], outputProtocols: ["tee"] })).ready,
    ).toBe(true)
    expect(await programs.check({ program: "ffmpeg", inputProtocols: ["tee", "fd"] })).toMatchObject({
      reason: "build_lacks",
      lacks: ["input protocol tee", "input protocol fd"],
    })
  })

  test("is not said of a build that would not give the list: it did not answer", async () => {
    const script = 'case "$2" in -version) echo "ffmpeg version 3.0" ;; *) echo "Missing argument" >&2; exit 1 ;; esac'
    fakeProgram(place.bin, "ffmpeg", script)
    const programs = createPrograms(contextOf(place))
    expect(await programs.check({ program: "ffmpeg", decoders: ["png"], inputProtocols: ["file"] })).toEqual({
      ready: false,
      reason: "program_missing",
      program: "ffmpeg",
      missing: "no_answer",
      detail: "ffmpeg failed (exit 1): Missing argument",
    })
    expect(programs.used()).toEqual([{ name: "ffmpeg", version: "3.0" }])
  })
})

describe("a build that gives no list", () => {
  test("did not answer, also when it ends as if it had", async () => {
    // It says its version, and to any other question prints its usage and ends well.
    fakeProgram(
      place.bin,
      "ffmpeg",
      'case "$2" in -version) echo "ffmpeg version 9.9" ;; *) echo "usage: ffmpeg" ;; esac',
    )
    const programs = createPrograms(contextOf(place))
    for (const need of [{ encoders: ["png"] }, { filters: ["scale"] }, { inputProtocols: ["file"] }]) {
      expect(await programs.check({ program: "ffmpeg", ...need })).toMatchObject({
        ready: false,
        reason: "program_missing",
        missing: "no_answer",
      })
    }
    expect(await programs.check({ program: "ffmpeg", encoders: ["png"] })).toMatchObject({
      detail: "ffmpeg did not give its encoders.",
    })
    // What needs no list is not held back by it.
    expect((await programs.check({ program: "ffmpeg" })).ready).toBe(true)
  })
})

describe("the questions of one call", () => {
  test("are asked once each, and only those a need names", async () => {
    fakeBuild(place.bin, "ffmpeg", NEW)
    const programs = createPrograms(contextOf(place))
    await Promise.all([
      programs.check({ program: "ffmpeg", encoders: ["png", "aac"], inputProtocols: ["file"] }),
      programs.check({ program: "ffmpeg", encoders: ["libx264"], outputProtocols: ["pipe"] }),
    ])
    await programs.check({ program: "ffmpeg", encoders: ["pcm_s16le"] })
    expect(runsOf(place.bin, "ffmpeg").sort()).toEqual([
      "-hide_banner -encoders",
      "-hide_banner -protocols",
      "-hide_banner -version",
    ])
  })

  test("are asked again by the next call, which sees a program that was replaced", async () => {
    fakeBuild(place.bin, "ffmpeg", NEW)
    const need = { program: "ffmpeg", encoders: ["libwebp"] } as const
    expect((await createPrograms(contextOf(place)).check(need)).ready).toBe(false)
    fakeBuild(place.bin, "ffmpeg", OLD)
    expect(await createPrograms(contextOf(place)).check(need)).toMatchObject({
      ready: true,
      version: "4.4.2-0ubuntu0.22.04.1",
    })
  })
})

describe("a call that was cancelled", () => {
  test("is told so, also where nothing would be run", async () => {
    fakeBuild(place.bin, "ffmpeg", NEW)
    const controller = new AbortController()
    const programs = createPrograms({ ...contextOf(place), signal: controller.signal })
    expect((await programs.check({ program: "ffmpeg", encoders: ["png"] })).ready).toBe(true)
    controller.abort()
    // The answers are kept, and the program after this one is not on PATH at all.
    for (const need of [{ program: "ffmpeg", encoders: ["png"] }, { program: "ffprobe" }] as const) {
      const error = await programs.check(need).catch((e: unknown) => e)
      expect(isAbortError(error)).toBe(true)
    }
  })
})

describe("the programs a call used", () => {
  test("are those that said their version, in the order of the closed list", async () => {
    fakeBuild(place.bin, "ffmpeg", NEW)
    fakeBuild(place.bin, "ffprobe", OLD)
    const programs = createPrograms(contextOf(place))
    expect(programs.used()).toEqual([])
    await programs.check({ program: "ffmpeg", encoders: ["libwebp"] })
    await programs.check({ program: "rsvg-convert" })
    await programs.check({ program: "ffprobe" })
    expect(programs.used()).toEqual([
      { name: "ffprobe", version: "4.4.2-0ubuntu0.22.04.1" },
      { name: "ffmpeg", version: "8.1.2" },
    ])
  })
})
