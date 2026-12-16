import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { readFileSync, renameSync, writeFileSync } from "node:fs"
import type { FileHandle } from "node:fs/promises"
import { join } from "node:path"
import { isAbortError, isToolError } from "../errors"
import { openJudged, type JudgedFile } from "../judged"
import { createPrograms } from "./call"
import { contextOf, fakeBuild, fakeProgram, makePlace, runsOf, type Place } from "./programs.testing"
import { DEMUXERS, THREADS, runProgram } from "./run"

/** A build that reads a WAV, and one that lacks an encoder and two filters. */
const BUILD = "ffmpeg-7.1.6"
const VERSION = "7.1.6-0+deb13u1"
const LEAN = "ffmpeg-8.1.2"
/** A run of ffprobe that needs nothing of its build beside what its inputs do. */
const PROBE = { program: "ffprobe" } as const
const LIMIT = 10_000
/** What makes a judged WAV the input a program reads as its descriptor 3. */
const WAV_INPUT = "-threads 4 -protocol_whitelist file -f wav -i /dev/fd/3"

let place: Place
let opened: JudgedFile[]

beforeEach(() => {
  place = makePlace()
  opened = []
  writeFileSync(join(place.cwd, "letters"), "ABCDEFGHIJ")
  writeFileSync(join(place.cwd, "digits"), "0123456789")
})

afterEach(async () => {
  for (const file of opened) await file.close()
  place.remove()
})

async function judged(name: string): Promise<JudgedFile> {
  const file = await openJudged(name, contextOf(place))
  opened.push(file)
  return file
}

/** A judged file as an input a build of the tests can read. */
const wav = async (name: string) => ({ file: await judged(name), demuxer: "wav" as const })

/** A fake of a program that prints the files it was handed, in the order given, whatever it is told. */
const prints = (program: "ffprobe" | "ffmpeg", ...descriptors: number[]) =>
  fakeBuild(place.bin, program, BUILD, `/bin/cat ${descriptors.map((fd) => `/dev/fd/${fd}`).join(" ")}`)

/** The arguments of the last run of a fake. */
const lastRun = (program: string) => runsOf(place.bin, program).at(-1)

describe("the arguments of a run of ffprobe or ffmpeg", () => {
  test("start as every run of the program does, then name each input by what holds the program to it", async () => {
    prints("ffprobe", 3)
    const programs = createPrograms(contextOf(place))
    const one = { need: PROBE, inputs: [await wav("letters")], rest: ["-show_format"], timeoutMs: LIMIT }
    expect(await runProgram(programs, one)).toMatchObject({
      ran: true,
      result: { code: 0, stdout: "ABCDEFGHIJ", stderr: "" },
      program: { name: "ffprobe", version: VERSION },
    })
    expect(lastRun("ffprobe")).toBe(`-hide_banner -loglevel error ${WAV_INPUT} -show_format`)
    expect(programs.used()).toEqual([{ name: "ffprobe", version: VERSION }])
  })

  test("keep ffmpeg from standard input, bound its threads, and put each part in its place", async () => {
    prints("ffmpeg", 4, 3)
    expect(THREADS).toBe(4)
    const inputs = [{ ...(await wav("letters")), options: ["-ss", "1"] }, await wav("digits")]
    const one = {
      need: { program: "ffmpeg" } as const,
      options: ["-y"],
      inputs,
      rest: ["-f", "null", "-"],
      timeoutMs: LIMIT,
    }
    const ran = await runProgram(createPrograms(contextOf(place)), one)
    expect(ran).toMatchObject({ result: { stdout: "0123456789ABCDEFGHIJ" } })
    expect(lastRun("ffmpeg")).toBe(
      `-nostdin -hide_banner -loglevel error -filter_threads 4 -filter_complex_threads 4 -y -ss 1 ${WAV_INPUT} ${WAV_INPUT.replace("fd/3", "fd/4")} -f null -`,
    )
  })

  test("tell the demuxer of a QuickTime file to follow nothing the file names", async () => {
    prints("ffprobe", 3)
    const inputs = [{ file: await judged("letters"), demuxer: "mov" as const }]
    await runProgram(createPrograms(contextOf(place)), { need: PROBE, inputs, timeoutMs: LIMIT })
    expect(lastRun("ffprobe")).toBe(
      "-hide_banner -loglevel error -threads 4 -protocol_whitelist file -enable_drefs 0 -use_absolute_path 0 -f mov -i /dev/fd/3",
    )
  })

  test("are each an argument of their own, as the program takes them", async () => {
    fakeBuild(place.bin, "ffprobe", BUILD, 'printf "%s\\n" "$@"')
    const inputs = [{ ...(await wav("letters")), options: ["-ss", "1.5"] }]
    const one = { need: PROBE, options: ["-v", "0"], inputs, rest: ["-of", "json"], timeoutMs: LIMIT }
    const ran = await runProgram(createPrograms(contextOf(place)), one)
    expect(ran.ran && ran.result.stdout.trim().split("\n")).toEqual([
      ...["-hide_banner", "-loglevel", "error", "-v", "0", "-ss", "1.5"],
      ...["-threads", "4", "-protocol_whitelist", "file", "-f", "wav", "-i", "/dev/fd/3", "-of", "json"],
    ])
  })

  test("are refused when a tool writes an input among them, which the run's inputs alone name", async () => {
    prints("ffprobe", 3)
    const input = await wav("letters")
    for (const one of [
      { need: PROBE, inputs: [input], rest: ["-i", "other"], timeoutMs: LIMIT },
      { need: PROBE, inputs: [input], options: ["-f", "concat", "/dev/fd/3"], timeoutMs: LIMIT },
      { need: PROBE, inputs: [{ ...input, options: ["-i", "x"] }], timeoutMs: LIMIT },
    ]) {
      const error = await runProgram(createPrograms(contextOf(place)), one).catch((e: unknown) => e)
      expect(error).toMatchObject({ code: "internal_error" })
    }
    expect(runsOf(place.bin, "ffprobe")).toEqual([])
  })

  test("name no demuxer that reads a list of files or a pattern of names", () => {
    for (const none of ["concat", "image2", "hls", "dash", "sdp", "lavfi"]) {
      expect((DEMUXERS as readonly string[]).includes(none)).toBe(false)
    }
  })
})

describe("ffprobe run on judged files", () => {
  test("is asked for what its inputs need of its build, though the tool named none of it", async () => {
    prints("ffprobe", 3)
    await runProgram(createPrograms(contextOf(place)), {
      need: PROBE,
      inputs: [await wav("letters")],
      timeoutMs: LIMIT,
    })
    expect(runsOf(place.bin, "ffprobe")).toEqual(
      expect.arrayContaining(["-hide_banner -protocols", "-hide_banner -demuxers"]),
    )
  })

  test("is not run on an input whose demuxer its build lacks", async () => {
    prints("ffprobe", 3)
    const inputs = [{ file: await judged("letters"), demuxer: "ico" as const }]
    const ran = await runProgram(createPrograms(contextOf(place)), { need: PROBE, inputs, timeoutMs: LIMIT })
    expect(ran).toMatchObject({ ran: false, why: { reason: "build_lacks", lacks: ["demuxer ico"] } })
    expect(runsOf(place.bin, "ffprobe").some((run) => run.includes("-i"))).toBe(false)
  })

  test("is ffprobe still, with what its inputs need, when the run holds what only another program's does", async () => {
    prints("ffprobe", 3)
    // A value a tool could build by mistake: the program tells what the run is, not what else it holds.
    const stray = { need: PROBE, inputs: [await wav("letters")], file: await judged("digits"), timeoutMs: LIMIT }
    const ran = await runProgram(createPrograms(contextOf(place)), stray)
    expect(ran).toMatchObject({ result: { stdout: "ABCDEFGHIJ" } })
    expect(lastRun("ffprobe")).toBe(`-hide_banner -loglevel error ${WAV_INPUT}`)
  })

  test("reads the file from its start every time, whoever read it before", async () => {
    prints("ffprobe", 3)
    const programs = createPrograms(contextOf(place))
    const input = await wav("letters")
    // The tool has read from the file, and each run has a program read all of it.
    await input.file.handle.read(Buffer.alloc(6), 0, 6, null)
    for (let time = 0; time < 3; time++) {
      const ran = await runProgram(programs, { need: PROBE, inputs: [input], timeoutMs: LIMIT })
      expect(ran).toMatchObject({ result: { stdout: "ABCDEFGHIJ" } })
    }
  })

  test("is handed an open that is closed once the run is over", async () => {
    prints("ffprobe", 3)
    const input = await wav("letters")
    const given: FileHandle[] = []
    const file = { ...input.file, reopen: async () => given[given.push(await input.file.reopen()) - 1]! }
    await runProgram(createPrograms(contextOf(place)), { need: PROBE, inputs: [{ ...input, file }], timeoutMs: LIMIT })
    expect(given).toHaveLength(1)
    expect(await given[0]!.stat().catch(() => "closed")).toBe("closed")
    expect((await input.file.handle.stat()).size).toBe(10)
  })

  test("is started in the root unless the tool names a directory, and gives its bytes to a sink", async () => {
    fakeBuild(place.bin, "ffprobe", BUILD, "pwd")
    const programs = createPrograms(contextOf(place))
    const chunks: Uint8Array[] = []
    const bytes = { max: 1000, take: (chunk: Uint8Array) => void chunks.push(chunk) }
    const ran = await runProgram(programs, { need: PROBE, bytes, timeoutMs: LIMIT })
    expect(Buffer.concat(chunks).toString()).toBe("/\n")
    expect(ran).toMatchObject({ result: { code: 0, stdout: "", bytes: 2 } })
    const there = await runProgram(programs, { need: PROBE, cwd: place.bin, timeoutMs: LIMIT })
    expect(there).toMatchObject({ result: { stdout: `${place.bin}\n` } })
  })

  test("is not run on a file whose name has come to another file", async () => {
    prints("ffprobe", 3)
    const input = await wav("letters")
    writeFileSync(join(place.cwd, "other"), "another file")
    renameSync(join(place.cwd, "other"), join(place.cwd, "letters"))
    const one = { need: PROBE, inputs: [input], timeoutMs: LIMIT }
    const error = await runProgram(createPrograms(contextOf(place)), one).catch((e: unknown) => e)
    expect(isToolError(error) && error.code).toBe("stale")
    expect(runsOf(place.bin, "ffprobe").some((run) => run.includes("-i"))).toBe(false)
  })

  test("closes the opens it made when a later file cannot be opened again", async () => {
    prints("ffprobe", 3)
    const first = await wav("letters")
    const second = await wav("digits")
    const given: FileHandle[] = []
    const file = { ...first.file, reopen: async () => given[given.push(await first.file.reopen()) - 1]! }
    renameSync(join(place.cwd, "digits"), join(place.cwd, "gone"))
    const one = { need: PROBE, inputs: [{ ...first, file }, second], timeoutMs: LIMIT }
    const error = await runProgram(createPrograms(contextOf(place)), one).catch((e: unknown) => e)
    expect(isToolError(error) && error.code).toBe("stale")
    expect(given).toHaveLength(1)
    expect(await given[0]!.stat().catch(() => "closed")).toBe("closed")
  })
})

describe("rsvg-convert run on a judged file", () => {
  test("draws the one file it is handed, named after its options as the descriptor it is", async () => {
    const runs = join(place.bin, "rsvg-convert.runs")
    const script = `echo "$*" >> "${runs}"; test "$1" = --version && echo "rsvg-convert version 2.60.0" || /bin/cat "$3"`
    fakeProgram(place.bin, "rsvg-convert", script)
    const need = { program: "rsvg-convert" } as const
    const one = { need, options: ["--format", "png"], file: await judged("letters"), timeoutMs: LIMIT }
    expect(await runProgram(createPrograms(contextOf(place)), one)).toMatchObject({
      ran: true,
      result: { code: 0, stdout: "ABCDEFGHIJ" },
      program: { name: "rsvg-convert", version: "2.60.0" },
    })
    expect(runsOf(place.bin, "rsvg-convert")).toEqual(["--version", "--format png /dev/fd/3"])
  })
})

describe("a program that is not ready", () => {
  test("is not run, and the answer says why", async () => {
    const programs = createPrograms(contextOf(place))
    const ran = await runProgram(programs, { need: PROBE, timeoutMs: LIMIT })
    expect(ran).toEqual({
      ran: false,
      why: { ready: false, reason: "program_missing", program: "ffprobe", missing: "path" },
    })
  })

  test("is not run when its build lacks what the run needs", async () => {
    fakeBuild(place.bin, "ffmpeg", LEAN, `echo ran >> "${join(place.root, "ran")}"`)
    const need = { program: "ffmpeg", encoders: ["libwebp"], filters: ["scale"] } as const
    const ran = await runProgram(createPrograms(contextOf(place)), { need, rest: ["encode"], timeoutMs: LIMIT })
    expect(ran).toMatchObject({ ran: false, why: { reason: "build_lacks", lacks: ["encoder libwebp"] } })
    expect(() => readFileSync(join(place.root, "ran"))).toThrow()
  })
})

describe("a run that says when its program is about to be started", () => {
  test("says so once, after the build was asked and the file was opened for it, and before the program ran", async () => {
    const ran = join(place.root, "ran")
    fakeBuild(place.bin, "ffprobe", BUILD, `echo ran >> "${ran}"`)
    const seen: string[] = []
    const starting = () => {
      seen.push(`asked ${runsOf(place.bin, "ffprobe").length}`)
      seen.push(
        `ran ${(() => {
          try {
            return readFileSync(ran, "utf8").length > 0
          } catch {
            return false
          }
        })()}`,
      )
    }
    const one = { need: PROBE, inputs: [await wav("letters")], timeoutMs: LIMIT, starting }
    expect(await runProgram(createPrograms(contextOf(place)), one)).toMatchObject({ ran: true })
    // The version, the protocols and the demuxers were asked for, and the program had not run on the file yet.
    expect(seen).toEqual(["asked 3", "ran false"])
    expect(readFileSync(ran, "utf8")).toBe("ran\n")
  })

  test("does not say so of a program that is not ready, nor of one whose file cannot be opened again", async () => {
    let started = 0
    const starting = () => void started++
    const programs = createPrograms(contextOf(place))
    expect(await runProgram(programs, { need: PROBE, timeoutMs: LIMIT, starting })).toMatchObject({ ran: false })
    prints("ffprobe", 3)
    const input = await wav("letters")
    writeFileSync(join(place.cwd, "other"), "another file")
    renameSync(join(place.cwd, "other"), join(place.cwd, "letters"))
    const one = { need: PROBE, inputs: [input], timeoutMs: LIMIT, starting }
    const error = await runProgram(createPrograms(contextOf(place)), one).catch((e: unknown) => e)
    expect([isToolError(error) && error.code, started]).toEqual(["stale", 0])
  })

  test("does not say so of a call that was stopped while its file was opened, and starts nothing then", async () => {
    prints("ffprobe", 3)
    const call = new AbortController()
    const input = await wav("letters")
    // The open succeeds, and the call was stopped by the time it did.
    const reopen = async () => {
      const handle = await input.file.reopen()
      call.abort()
      return handle
    }
    let started = 0
    const programs = createPrograms({ ...contextOf(place), signal: call.signal })
    const one = { need: PROBE, inputs: [{ ...input, file: { ...input.file, reopen } }], timeoutMs: LIMIT }
    const error = await runProgram(programs, { ...one, starting: () => void started++ }).catch((e: unknown) => e)
    expect([isAbortError(error), started]).toEqual([true, 0])
    expect(runsOf(place.bin, "ffprobe").some((run) => run.includes("-i"))).toBe(false)
  })
})
