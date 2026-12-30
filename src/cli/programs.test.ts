import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs"
import { delimiter, join } from "node:path"
import { fakeBuild, fakeProgram, makePlace, type Place } from "../core/programs/programs.testing"
import { needed, type NeedKind } from "../core/programs/needs"
import { NEEDS, NEEDS_OF_SOME } from "../core/programs/report"
import { EXIT_FAILED, EXIT_OK, EXIT_USAGE, type CliIo } from "./cli"
import { PROFILE, cli } from "./testing"

/** The test profile with the settings that name a program. */
const profile = {
  ...PROFILE,
  options: { ...PROFILE.options, ffprobe_path: "path", ffmpeg_path: "path", rsvg_convert_path: "path" },
} as const

let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => {
  place.remove()
})

/** Runs `programs` as a person in the place's working directory would, with the place's programs on `PATH`. */
function programs(argv: string[] = [], more: Partial<CliIo> = {}, directories: string[] = [place.bin]) {
  const env = { PATH: directories.join(delimiter), HOME: place.root }
  return cli(["programs", ...argv], "", { profile, env, cwd: () => place.cwd, ...more })
}

/**
 * A fake of ffprobe or ffmpeg whose build holds all the tools need of it, and what one kind of call alone needs,
 * less the names `without` holds: it says a version, and lists the protocols, the formats, the encoders, the
 * filters, the codecs and the options as a build of FFmpeg 8 lays them out.
 */
function wholeBuild(dir: string, name: "ffprobe" | "ffmpeg", version = "9.1", without: string[] = []): string {
  const all = [...NEEDS, ...NEEDS_OF_SOME.map((some) => some.need)].filter(({ program }) => program === name)
  const build = (kind: NeedKind) => all.flatMap((one) => needed(one, kind)).filter((item) => !without.includes(item))
  const lists = join(dir, `${name}-lists`)
  mkdirSync(lists, { recursive: true })
  writeFileSync(join(lists, "version"), `${name} version ${version} Copyright (c) the FFmpeg developers\n`)
  writeFileSync(
    join(lists, "protocols"),
    "Supported file protocols:\nInput:\n  file\n  pipe\nOutput:\n  file\n  pipe\n",
  )
  const formats = "Formats:\n D.. = Demuxing supported\n .E. = Muxing supported\n ..d = Is a device\n ---\n"
  const format = (flags: string) => (one: string) => ` ${flags} ${one.padEnd(15)} a format\n`
  writeFileSync(join(lists, "demuxers"), formats + build("demuxers").map(format("D  ")).join(""))
  writeFileSync(join(lists, "muxers"), formats + build("muxers").map(format(" E ")).join(""))
  const encoders = "Encoders:\n V..... = Video\n A..... = Audio\n ------\n"
  writeFileSync(
    join(lists, "encoders"),
    encoders +
      build("encoders")
        .map((one) => ` V....D ${one} a codec\n`)
        .join(""),
  )
  const filters = "Filters:\n  T.. = Timeline support\n  | = Source or sink filter\n  ------\n"
  writeFileSync(
    join(lists, "filters"),
    filters +
      build("filters")
        .map((one) => ` .. ${one} A->A a filter\n`)
        .join(""),
  )
  const codecs = "Codecs:\n D..... = Decoding supported\n .E.... = Encoding supported\n -------\n"
  writeFileSync(
    join(lists, "codecs"),
    codecs +
      build("decodedCodecs")
        .map((one) => ` D.V... ${one.padEnd(20)} a codec\n`)
        .join(""),
  )
  const usage = `usage: ${name} [options] [[infile options] -i infile]... {[outfile options] outfile}...\n`
  writeFileSync(
    join(lists, "h"),
    usage +
      build("options")
        // Of an option that goes by two names this build has the first.
        .map((one) => `-${one.split("|")[0]}[:<stream_spec>]  an option\n`)
        .join(""),
  )
  return fakeProgram(
    dir,
    name,
    `case "$2" in -version|-protocols|-demuxers|-muxers|-encoders|-filters|-codecs|-h) /bin/cat "${lists}/\${2#-}" ;; *) exit 1 ;; esac`,
  )
}

const rsvg = (dir: string) => fakeProgram(dir, "rsvg-convert", 'echo "rsvg-convert version 2.60.0"')

describe("programs", () => {
  test("says of each program that it was not found and what would mend it, and ends with 1", async () => {
    const run = await programs()
    expect(run.code).toBe(EXIT_FAILED)
    expect(run.stderr).toBe("")
    expect(run.stdout.split("\n")).toEqual([
      "ffprobe: not found. ffprobe is in no directory of PATH that is searched. A person installs it, or names it with the ffprobe_path setting.",
      "ffmpeg: not found. ffmpeg is in no directory of PATH that is searched. A person installs it, or names it with the ffmpeg_path setting.",
      "rsvg-convert: not found. rsvg-convert is in no directory of PATH that is searched. A person installs it, or names it with the rsvg_convert_path setting.",
      `searched: ${place.bin}`,
      "",
    ])
  })

  test("says each program's version and where it is, and ends with 0 when every build lacks nothing", async () => {
    const paths = [wholeBuild(place.bin, "ffprobe"), wholeBuild(place.bin, "ffmpeg", "9.1-2"), rsvg(place.bin)]
    const run = await programs()
    expect(run.stdout.split("\n")).toEqual([
      `ffprobe: 9.1, at ${paths[0]}`,
      `ffmpeg: 9.1-2, at ${paths[1]}`,
      `rsvg-convert: 2.60.0, at ${paths[2]}`,
      "",
    ])
    expect(run).toMatchObject({ code: EXIT_OK, stderr: "" })
  })

  test("names what a build lacks of what the tools need, and ends with 1", async () => {
    const ffprobe = fakeBuild(place.bin, "ffprobe", "ffmpeg-7.1.6")
    wholeBuild(place.bin, "ffmpeg")
    rsvg(place.bin)
    const run = await programs()
    expect(run.code).toBe(EXIT_FAILED)
    expect(run.stdout.split("\n")[0]).toBe(
      `ffprobe: 7.1.6-0+deb13u1, at ${ffprobe}. Its build lacks demuxer mp3, demuxer ogg, demuxer apng, demuxer jpeg_pipe, demuxer gif, demuxer webp_pipe, demuxer ico.`,
    )
  })

  test.each<[said: string, version: string, without: string[], after: string, code: number]>([
    [
      "that a build writes no WebP, and ends with 0",
      "8.1.2",
      ["libwebp"],
      "It writes no WebP: its build lacks encoder libwebp.",
      EXIT_OK,
    ],
    [
      "that a build writes no WebP after what it lacks, and ends with 1",
      "7.1.6",
      ["ico", "libwebp"],
      "Its build lacks demuxer ico. It writes no WebP: its build lacks encoder libwebp.",
      EXIT_FAILED,
    ],
  ])("says %s", async (_, version, without, after, code) => {
    wholeBuild(place.bin, "ffprobe")
    const ffmpeg = wholeBuild(place.bin, "ffmpeg", version, without)
    rsvg(place.bin)
    const run = await programs()
    expect(run.stdout.split("\n")[1]).toBe(`ffmpeg: ${version}, at ${ffmpeg}. ${after}`)
    expect(run).toMatchObject({ code, stderr: "" })
  })

  test("says which file is started when a program was found by a link, and when a setting named it", async () => {
    const opt = join(place.root, "opt")
    mkdirSync(opt)
    const file = wholeBuild(opt, "ffprobe")
    symlinkSync(file, join(place.bin, "ffprobe"))
    wholeBuild(place.bin, "ffmpeg")
    const named = fakeProgram(place.root, "my-rsvg", 'echo "rsvg-convert version 2.60.0"')
    for (const [argv, env] of [
      [["--rsvg-convert-path", named], {}],
      [[], { DEMO_RSVG_CONVERT_PATH: named }],
    ] as const) {
      const run = await programs([...argv], { env: { PATH: place.bin, HOME: place.root, ...env } })
      const lines = run.stdout.split("\n")
      expect(lines[0]).toBe(`ffprobe: 9.1, at ${join(place.bin, "ffprobe")} -> ${file}`)
      expect(lines[2]).toBe(`rsvg-convert: 2.60.0, at ${named} (the rsvg_convert_path setting)`)
      expect(run.code).toBe(EXIT_OK)
    }
  })

  test("says that a program was found and did not answer, and ends with 1 for that alone", async () => {
    wholeBuild(place.bin, "ffprobe")
    wholeBuild(place.bin, "ffmpeg")
    const path = fakeProgram(place.bin, "rsvg-convert", "exit 3")
    const run = await programs()
    const lines = run.stdout.split("\n")
    expect(lines[2]).toStartWith(`rsvg-convert: no answer, at ${path}. rsvg-convert was found and did not answer.`)
    expect(lines).toHaveLength(4)
    expect(run.code).toBe(EXIT_FAILED)
  })

  test("says that a setting names no program, and names no directory of PATH: none was searched for it", async () => {
    wholeBuild(place.bin, "ffprobe")
    wholeBuild(place.bin, "ffmpeg")
    const run = await programs(["--rsvg-convert-path", join(place.root, "absent")])
    expect(run.stdout.split("\n").slice(2)).toEqual([
      "rsvg-convert: not found. The rsvg_convert_path setting names no program that can be run.",
      "",
    ])
    expect(run.code).toBe(EXIT_FAILED)
  })

  test("marks a hidden character of a path, so that no name ends a line", async () => {
    const odd = join(place.root, "odd\nffmpeg 1.0, at")
    mkdirSync(odd)
    rsvg(odd)
    const lines = (await programs([], {}, [odd])).stdout.split("\n")
    const shown = join(place.root, "odd<U+000A>ffmpeg 1.0, at")
    expect(lines.slice(2)).toEqual([
      `rsvg-convert: 2.60.0, at ${join(shown, "rsvg-convert")}`,
      `searched: ${shown}`,
      "",
    ])
  })

  test("looks as a call in the directory --cwd names would, and names the entries of PATH it did not search", async () => {
    const project = join(place.root, "project")
    const inside = join(project, "node_modules", ".bin")
    mkdirSync(inside, { recursive: true })
    rsvg(inside)
    const run = await programs(["--cwd", "../project"], {}, [inside, "bin", "", place.bin])
    const lines = run.stdout.split("\n")
    expect(lines[2]).toStartWith("rsvg-convert: not found.")
    expect(lines.slice(3)).toEqual([
      `searched: ${place.bin}`,
      `not searched, being relative or in the working directory: ${JSON.stringify(inside)}, "bin", ""`,
      "",
    ])
    // From the place's own working directory the same entry is outside it, and the program in it is found.
    expect((await programs([], {}, [inside, "bin"])).stdout.split("\n").slice(2)).toEqual([
      `rsvg-convert: 2.60.0, at ${join(inside, "rsvg-convert")}`,
      `searched: ${inside}`,
      'not searched, being relative or in the working directory: "bin"',
      "",
    ])
  })

  test("reads a relative --cwd as the system does: above a link is above what the link leads to", async () => {
    const inside = join(place.root, "project", "bin")
    mkdirSync(join(place.root, "project", "deep"), { recursive: true })
    mkdirSync(inside)
    rsvg(inside)
    symlinkSync(join(place.root, "project", "deep"), join(place.cwd, "link"))
    const run = await programs(["--cwd", "link/.."], {}, [inside])
    expect(run.stdout.split("\n").slice(2)).toEqual([
      "rsvg-convert: not found. rsvg-convert is in no directory of PATH that is searched. A person installs it, or names it with the rsvg_convert_path setting.",
      "searched: no directory of PATH",
      `not searched, being relative or in the working directory: ${JSON.stringify(inside)}`,
      "",
    ])
  })

  test("asks for the directory it was started in only when it needs it, and says so when it has none", async () => {
    const cwd = () => {
      throw new Error("ENOENT: no such file or directory, uv_cwd")
    }
    expect((await programs(["--cwd", place.cwd], { cwd })).stdout).toContain(`searched: ${place.bin}`)
    for (const argv of [[], ["--cwd", "sub"]]) {
      const run = await programs(argv, { cwd })
      expect(run).toMatchObject({ code: EXIT_FAILED, stdout: "" })
      expect(run.stderr).toEndWith(
        "The directory the command was started in cannot be read. Name one with --cwd <dir>.\n",
      )
    }
  })

  test("ends with 1 and a line on stderr when it is cancelled", async () => {
    wholeBuild(place.bin, "ffprobe")
    const run = await programs([], { signal: AbortSignal.abort() })
    expect(run).toMatchObject({ code: EXIT_FAILED, stdout: "" })
    expect(run.stderr).toEndWith("The command was cancelled.\n")
  })

  test("says so when the working directory cannot be resolved, where nothing is searched", async () => {
    const run = await programs(["--cwd", join(place.root, "absent")])
    expect(run.code).toBe(EXIT_FAILED)
    expect(run.stdout.split("\n").slice(3)).toEqual([
      "searched: no directory of PATH",
      `The working directory ${join(place.root, "absent")} cannot be resolved, so nothing is searched.`,
      "",
    ])
  })
})

describe("the command line of programs", () => {
  test.each([
    [["--toolsets", "alpha"], 'Unknown option "--toolsets".'],
    [["--toolsets=alpha"], 'Unknown option "--toolsets".'],
    [["--read-only"], 'Unknown option "--read-only".'],
    [["--note", "x"], 'Unknown option "--note".'],
    [["extra"], 'Unknown option "extra".'],
    [["--cwd"], "Option --cwd needs a value."],
    [["--cwd="], "Option --cwd needs a value."],
    [["--ffmpeg-path", "relative/ffmpeg"], "--ffmpeg-path"],
  ])("%j is one line on stderr, exit 2 and nothing on stdout", async (argv, message) => {
    const run = await programs([...argv])
    expect(run.code).toBe(EXIT_USAGE)
    expect(run.stdout).toBe("")
    expect(run.stderr).toContain(message)
    expect(run.stderr).toEndWith("Use programs [--cwd <dir>].\n")
    expect(run.stderr.trim().split("\n")).toHaveLength(1)
  })

  test("reads no setting but those that name a program: a mistake in another does not stop it", async () => {
    const run = await programs([], {
      env: { PATH: place.bin, DEMO_TOOLSETS: "no-such-toolset", DEMO_READ_ONLY: "perhaps" },
    })
    expect(run.code).toBe(EXIT_FAILED)
    expect(run.stderr).toBe("")
  })

  test("is no tool: list does not hold it, and the usage of the command line names it", async () => {
    expect((await cli(["list"])).stdout).not.toContain("programs")
    expect((await cli(["bogus"])).stderr).toContain("or programs [--cwd <dir>].")
  })
})
