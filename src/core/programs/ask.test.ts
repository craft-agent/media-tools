import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdirSync, readFileSync, symlinkSync } from "node:fs"
import { join } from "node:path"
import { isAbortError, isToolError } from "../errors"
import type { ToolContext } from "../tool"
import { NO_DIRECTORY, askNames, askProtocols, askVersion, runBasics } from "./ask"
import { findProgram, planSearch, type FoundProgram } from "./find"
import { contextOf, fakeBuild, fakeProgram, makePlace, runsOf, type Place } from "./programs.testing"

let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => {
  place.remove()
})

function found(name: FoundProgram["name"], path: string): FoundProgram {
  return { name, path, file: path, from: "path" }
}

/** The basics of a call's runs, from the search its context gives. */
async function basicsOf(ctx: ToolContext) {
  return runBasics(ctx, await planSearch(ctx))
}

describe("the version a program is asked for", () => {
  test("is what a build of ffmpeg or ffprobe says of itself", async () => {
    const basics = await basicsOf(contextOf(place))
    const ffmpeg = found("ffmpeg", fakeBuild(place.bin, "ffmpeg", "ffmpeg-7.1.6"))
    const ffprobe = found("ffprobe", fakeBuild(place.bin, "ffprobe", "ffmpeg-4.4.2"))
    expect(await askVersion(ffmpeg, basics)).toEqual({ answer: "7.1.6-0+deb13u1" })
    expect(await askVersion(ffprobe, basics)).toEqual({ answer: "4.4.2-0ubuntu0.22.04.1" })
    expect(runsOf(place.bin, "ffmpeg")).toEqual(["-hide_banner -version"])
  })

  test("is asked of rsvg-convert in its own words", async () => {
    const script = 'test "$*" = "--version" && echo "rsvg-convert version 2.60.0"'
    const program = found("rsvg-convert", fakeProgram(place.bin, "rsvg-convert", script))
    expect(await askVersion(program, await basicsOf(contextOf(place)))).toEqual({ answer: "2.60.0" })
  })

  test("is no answer when the program fails, with its last words", async () => {
    const program = found("ffmpeg", fakeProgram(place.bin, "ffmpeg", "echo 'dyld: Library not loaded' >&2; exit 134"))
    expect(await askVersion(program, await basicsOf(contextOf(place)))).toEqual({
      noAnswer: "ffmpeg failed (exit 134): dyld: Library not loaded",
    })
  })

  test("is no answer when the program says something else", async () => {
    const program = found("ffmpeg", fakeProgram(place.bin, "ffmpeg", "echo 'hello'"))
    expect(await askVersion(program, await basicsOf(contextOf(place)))).toEqual({
      noAnswer: "ffmpeg did not say its version.",
    })
  })

  test("is no answer when the file is gone or cannot be run", async () => {
    const basics = await basicsOf(contextOf(place))
    expect(await askVersion(found("ffmpeg", join(place.bin, "absent")), basics)).toEqual({
      noAnswer: "ffmpeg was not found; is it installed and on PATH?",
    })
  })

  test("is no answer when the program does not finish, and the program is stopped", async () => {
    const program = found("ffprobe", fakeProgram(place.bin, "ffprobe", "exec /bin/sleep 30"))
    const started = Date.now()
    expect(await askVersion(program, await basicsOf(contextOf(place)), 300)).toEqual({
      noAnswer: "ffprobe did not finish within 1 s.",
    })
    expect(Date.now() - started).toBeLessThan(5000)
  })

  test("throws when the call is cancelled", async () => {
    const program = found("ffmpeg", fakeProgram(place.bin, "ffmpeg", "exec /bin/sleep 30"))
    const controller = new AbortController()
    const basics = await basicsOf({ ...contextOf(place), signal: controller.signal })
    setTimeout(() => controller.abort(), 100)
    const error = await askVersion(program, basics).catch((e: unknown) => e)
    expect(isAbortError(error)).toBe(true)
  })

  test("throws a fault that says nothing of the program", async () => {
    // A name no file can have: the process cannot be made, whatever the program is.
    const program = found("ffmpeg", `${join(place.bin, "ffmpeg")}\0`)
    const error = await askVersion(program, await basicsOf(contextOf(place))).catch((e: unknown) => e)
    expect(isToolError(error) && error.code).toBe("internal_error")
  })
})

describe("how a program is started for a question", () => {
  test("as the file it was found to be, whatever its path leads to by then", async () => {
    const real = fakeProgram(place.bin, "real", 'echo "ffmpeg version 8.0"')
    const other = fakeProgram(place.bin, "other", 'echo "ffmpeg version 0.1"')
    const program: FoundProgram = { name: "ffmpeg", path: other, file: real, from: "path" }
    expect(await askVersion(program, await basicsOf(contextOf(place)))).toEqual({ answer: "8.0" })
  })

  test("with the directories the lookup searched as PATH, and nothing else of the call's", async () => {
    const seen = join(place.root, "seen")
    const script = `echo "PATH=$PATH HOME=$HOME TOKEN=$TOKEN" > "${seen}"; echo "ffmpeg version 1"`
    const program = found("ffmpeg", fakeProgram(place.bin, "ffmpeg", script))
    const ctx = contextOf(place, [place.cwd, "relative", place.bin])
    const env = { ...ctx.runtime!.env, TOKEN: "secret" }
    await askVersion(program, await basicsOf({ ...ctx, runtime: { cli: "tools-cli", env } }))
    expect(readFileSync(seen, "utf8")).toBe(`PATH=${place.bin} HOME=${place.root} TOKEN=\n`)
  })

  test("with a PATH that names no directory when none was searched, never an empty one", async () => {
    // The program names a helper, and the working directory holds a file of that name.
    fakeProgram(place.cwd, "helper", 'echo "ffmpeg version from-the-working-directory"')
    const wrapper = fakeProgram(place.bin, "wrapper", 'echo "PATH=$PATH" >&2; helper')
    for (const directories of [[], [place.cwd], ["relative"]]) {
      const basics = await basicsOf(contextOf(place, directories))
      expect(basics.set.PATH).toBe(NO_DIRECTORY)
      const asked = await askVersion(found("ffmpeg", wrapper), basics)
      expect("noAnswer" in asked && asked.noAnswer).toContain("ffmpeg failed (exit 127)")
    }
  })

  test("as a script that the system tells its own path, whatever name it was found by", async () => {
    mkdirSync(join(place.root, "cellar"))
    const seen = join(place.root, "seen")
    const script = `echo "$0" > "${seen}"; echo "ffmpeg version 1"`
    const real = fakeProgram(join(place.root, "cellar"), "launcher", script)
    symlinkSync(real, join(place.bin, "ffmpeg"))
    const program = await findProgram("ffmpeg", contextOf(place))
    if ("missing" in program) throw new Error("the fixture was not found")
    expect(await askVersion(program, await basicsOf(contextOf(place)))).toEqual({ answer: "1" })
    expect(readFileSync(seen, "utf8")).toBe(`${real}\n`)
  })

  test("for a version that is one word and names no directory: a path in its place is no answer", async () => {
    const program = found("ffmpeg", fakeProgram(place.bin, "ffmpeg", 'echo "ffmpeg version $0 Copyright"'))
    expect(await askVersion(program, await basicsOf(contextOf(place)))).toEqual({
      noAnswer: "ffmpeg did not say its version.",
    })
  })

  test("in the root, never in the working directory", async () => {
    const seen = join(place.root, "seen")
    const program = found("ffprobe", fakeProgram(place.bin, "ffprobe", `pwd > "${seen}"; echo "ffprobe version 1"`))
    await askVersion(program, await basicsOf(contextOf(place)))
    expect(readFileSync(seen, "utf8")).toBe("/\n")
  })
})

describe("the lists a build is asked for", () => {
  test("are its protocols by direction", async () => {
    const program = found("ffmpeg", fakeBuild(place.bin, "ffmpeg", "ffmpeg-8.1.2"))
    const asked = await askProtocols(program, await basicsOf(contextOf(place)))
    expect("answer" in asked && [...asked.answer.input].sort()).toEqual(["concat", "crypto", "fd", "file", "pipe"])
    expect("answer" in asked && [...asked.answer.output].sort()).toEqual(["file", "pipe", "tee"])
    expect(runsOf(place.bin, "ffmpeg")).toEqual(["-hide_banner -protocols"])
  })

  test("are the names of its formats, its codecs and its filters", async () => {
    const program = found("ffprobe", fakeBuild(place.bin, "ffprobe", "ffmpeg-8.1.2"))
    const basics = await basicsOf(contextOf(place))
    const names = async (list: Parameters<typeof askNames>[1]) => {
      const asked = await askNames(program, list, basics)
      return "answer" in asked ? [...asked.answer].sort() : asked.noAnswer
    }
    expect(await names("muxers")).toEqual(["matroska", "mjpeg", "mp4", "rawvideo", "wav", "webp"])
    expect(await names("encoders")).toEqual(["aac", "libx264", "mjpeg", "pcm_s16le", "png"])
    expect(await names("filters")).toEqual(["amix", "anullsrc", "aresample", "overlay", "scale"])
    expect(runsOf(place.bin, "ffprobe")).toEqual([
      "-hide_banner -muxers",
      "-hide_banner -encoders",
      "-hide_banner -filters",
    ])
  })

  test("are the codecs it decodes, by the names a header gives them, and the options its long help names", async () => {
    for (const [build, sync] of [
      ["ffmpeg-4.4.2", "vsync"],
      ["ffmpeg-9.1", "fps_mode"],
    ] as const) {
      const within = makePlace()
      try {
        const program = found("ffmpeg", fakeBuild(within.bin, "ffmpeg", build))
        const basics = await basicsOf(contextOf(within))
        const codecs = await askNames(program, "codecs", basics)
        const options = await askNames(program, "options", basics)
        const has = (asked: typeof codecs, name: string) => "answer" in asked && asked.answer.has(name)
        expect([build, has(codecs, "h264"), has(codecs, "amr_nb"), has(codecs, "a64_multi")]).toEqual([
          build,
          true,
          true,
          false,
        ])
        expect([build, has(options, sync), has(options, "enc_time_base"), has(options, "autorotate")]).toEqual([
          build,
          true,
          true,
          true,
        ])
        expect(runsOf(within.bin, "ffmpeg")).toEqual(["-hide_banner -codecs", "-hide_banner -h long"])
      } finally {
        within.remove()
      }
    }
  })

  test("are no answer when the program prints something else and ends well", async () => {
    const program = found("ffmpeg", fakeProgram(place.bin, "ffmpeg", 'echo "usage: ffmpeg [options]"'))
    const basics = await basicsOf(contextOf(place))
    expect(await askNames(program, "encoders", basics)).toEqual({ noAnswer: "ffmpeg did not give its encoders." })
    expect(await askNames(program, "filters", basics)).toEqual({ noAnswer: "ffmpeg did not give its filters." })
    expect(await askNames(program, "codecs", basics)).toEqual({ noAnswer: "ffmpeg did not give its codecs." })
    expect(await askNames(program, "options", basics)).toEqual({ noAnswer: "ffmpeg did not give its options." })
    expect(await askProtocols(program, basics)).toEqual({ noAnswer: "ffmpeg did not give its protocols." })
  })

  test("are no answer when the build does not know the question", async () => {
    const program = found(
      "ffmpeg",
      fakeProgram(place.bin, "ffmpeg", "echo \"Unrecognized option 'filters'.\" >&2; exit 1"),
    )
    expect(await askNames(program, "filters", await basicsOf(contextOf(place)))).toEqual({
      noAnswer: "ffmpeg failed (exit 1): Unrecognized option 'filters'.",
    })
  })
})
