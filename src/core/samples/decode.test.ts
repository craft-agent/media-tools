import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { chmodSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { ToolError, isAbortError } from "../errors"
import { NEWEST, OLDEST, putBytes, untilStarted, type RecordedBuild } from "../file/file.testing"
import { openJudged } from "../judged"
import { createPrograms } from "../programs/call"
import { contextOf, fakeBuild, makePlace, runsOf, type Place } from "../programs/programs.testing"
import { startTimeLimit } from "../result"
import type { ToolContext } from "../tool"
import { decodeSamples, type SamplesFailed, type SamplesNotRun, type SamplesRead, type SoundStream } from "./decode"
import { MAX_SAMPLE_MAGNITUDE } from "./limits"
import { auOf, collector, floatBytes, keptSamples, wavFixture } from "./samples.testing"
import type { Geometry, StartSamples, TakeSamples } from "./sound"

let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => place.remove())

/** How a stream is decoded in a test. */
type How = {
  build?: RecordedBuild
  /** A line of shell for the fake's run on the file; `false` for no fake to be made. */
  decode?: string | false
  stream?: Partial<SoundStream>
  timeoutMs?: number
  ctx?: ToolContext
  take?: TakeSamples
  start?: StartSamples
}

/** The geometry of the fixture a fake ffmpeg writes unless told otherwise. */
const S16: Geometry = { rate: 44_100, channels: 2 }

/** The line of shell by which a fake ffmpeg writes these bytes. */
function gives(bytes = auOf(S16, keptSamples("s16.wav"))): string {
  return `/bin/cat "${putBytes(place, "written.au", bytes)}"`
}

/** Decodes a file put into the place, and gives what was read, what was started and the samples handed over. */
async function decoded(how: How = {}): Promise<SamplesRead & { samples: number[]; started: Geometry[] }> {
  if (how.decode !== false) fakeBuild(place.bin, "ffmpeg", how.build ?? NEWEST, how.decode ?? gives())
  const ctx = how.ctx ?? contextOf(place)
  const time = startTimeLimit(how.timeoutMs ?? 60_000, ctx.signal)
  const file = await openJudged(putBytes(place, "s16.wav", wavFixture("s16.wav")), ctx)
  const taken = collector()
  const started: Geometry[] = []
  const start: StartSamples = (geometry) => {
    started.push(geometry)
    return how.take ?? taken.take
  }
  try {
    const programs = createPrograms({ ...ctx, signal: time.signal })
    const stream = { index: 0, codec: "pcm_s16le", ...how.stream }
    const read = await decodeSamples(file, "wav", stream, { programs, time }, how.start ?? start)
    return { ...read, samples: taken.samples(), started }
  } finally {
    time.end()
    await file.close()
  }
}

/** The runs of the fake ffmpeg on a file. */
function runsOnFile(): string[] {
  return runsOf(place.bin, "ffmpeg").filter((run) => run.includes("/dev/fd/"))
}

/** Makes a fake ffmpeg whose list of filters holds none, and which answers and runs as the newest build otherwise. */
function fakeWithoutFilters(): void {
  const script = fakeBuild(place.bin, "ffmpeg", NEWEST, gives())
  const real = join(place.bin, "ffmpeg.real")
  renameSync(script, real)
  writeFileSync(script, `#!/bin/sh\ncase "$2" in -filters) echo "Filters:" ;; *) exec "${real}" "$@" ;; esac\n`)
  chmodSync(script, 0o755)
}

/** What a result of ffmpeg lists under `failed`. */
const failed = (reason: SamplesFailed["reason"], detail: string): SamplesFailed => ({
  reason,
  program: "ffmpeg",
  detail,
})

/** What a result lists under `not_run` for the call's time. */
const timeLimit = (detail: string): SamplesNotRun => ({ reason: "time_limit", program: "ffmpeg", detail })

/** The failure of a program that did not start its output with the header it was asked for. */
const NO_HEADER = failed("unreadable_output", "ffmpeg wrote no header of the 64-bit floats it was asked for.")

describe("the samples of a stream decoded by ffmpeg", () => {
  test.each([NEWEST, OLDEST] as const)("are those ffmpeg wrote, of the geometry it said: %s", async (build) => {
    const read = await decoded({ build })
    expect([read.geometry, read.frames, read.reported, read.failed, read.notRun]).toEqual([
      S16,
      32,
      [],
      undefined,
      undefined,
    ])
    expect(read.started).toEqual([S16])
    expect(floatBytes(read.samples)).toEqual(keptSamples("s16.wav"))
  })

  test.each([NEWEST, OLDEST] as const)("are asked of one stream as it is, with its demuxer: %s", async (build) => {
    await decoded({ build, stream: { index: 2 } })
    expect(runsOnFile()).toEqual([
      "-nostdin -hide_banner -loglevel error -filter_threads 4 -filter_complex_threads 4 -threads 4 -protocol_whitelist file -f wav -i /dev/fd/3 -map 0:2 -map_metadata -1 -threads 4 -c:a pcm_f64be -f au -",
    ])
    for (const option of ["-ss", "-ar", "-ac", "-af"]) expect(runsOnFile()[0]!.split(" ")).not.toContain(option)
  })

  test("are none for a sound of no frames, whose taker is started and never called", async () => {
    let taken = 0
    let started = 0
    const start = () => {
      started++
      return () => void taken++
    }
    const read = await decoded({ decode: gives(auOf(S16, new Uint8Array(0))), start })
    expect([read.geometry, read.frames, read.failed, started, taken]).toEqual([S16, 0, undefined, 1, 0])
  })

  test("come with what ffmpeg said of the file", async () => {
    const read = await decoded({ decode: `${gives()}; echo "[wav @ 0x1f2e] a word" >&2` })
    expect([read.frames, read.reported]).toEqual([32, ["[wav @ 0x*] a word"]])
  })
})

describe("a decoding that was not tried", () => {
  test("names the program that is in no searched directory", async () => {
    const read = await decoded({ decode: false })
    expect(read.notRun).toMatchObject({ reason: "program_missing", program: "ffmpeg" })
    expect([read.frames, read.reported]).toEqual([undefined, []])
  })

  test("names the codec the build does not decode, and does not run the build on the file", async () => {
    const read = await decoded({ stream: { codec: "a64_multi" } })
    expect(read.notRun).toEqual({
      reason: "build_lacks",
      program: "ffmpeg",
      lacks: ["decoder for codec a64_multi"],
      detail: "This build of ffmpeg (9.1) lacks decoder for codec a64_multi.",
    })
    expect(runsOnFile()).toEqual([])
  })

  test("names the filter the build lacks, and does not run the build on the file", async () => {
    fakeWithoutFilters()
    const read = await decoded({ decode: false })
    expect(read.notRun).toEqual({
      reason: "build_lacks",
      program: "ffmpeg",
      lacks: ["filter aresample"],
      detail: "This build of ffmpeg (9.1) lacks filter aresample.",
    })
    expect(runsOnFile()).toEqual([])
  })

  test("says that a stream has no codec to ask for", async () => {
    const read = await decoded({ stream: { codec: undefined } })
    expect(read.notRun).toEqual({
      reason: "build_lacks",
      program: "ffmpeg",
      detail: "ffprobe names no codec for the stream, so there is no decoder this build could be asked for.",
    })
    expect(runsOf(place.bin, "ffmpeg")).toEqual([])
  })

  test("is not started where no time is left for it", async () => {
    const read = await decoded({ timeoutMs: 0 })
    expect(read.notRun).toEqual(timeLimit("The call's time of 0 seconds passed before ffmpeg was started."))
    expect(runsOf(place.bin, "ffmpeg")).toEqual([])
  })
})

describe("a decoding that gave no samples to the end", () => {
  test("gives the program's exit and what it said", async () => {
    const read = await decoded({ decode: `${gives()}; echo "a word" >&2; exit 1` })
    expect([read.geometry, read.frames, read.reported, read.failed]).toEqual([
      undefined,
      undefined,
      ["a word"],
      failed("program_failed", "ffmpeg ended with exit 1."),
    ])
  })

  test("says which signal stopped the program", async () => {
    const read = await decoded({ decode: `${gives()}; kill -SEGV $$` })
    expect(read.failed).toEqual(failed("program_failed", "ffmpeg was stopped by SIGSEGV."))
  })

  test.each([
    ["nothing", () => "exit 0"],
    ["part of a header", () => gives(auOf(S16, new Uint8Array(0)).subarray(0, 20))],
    ["a WAV", () => gives(wavFixture("s16.wav"))],
  ])("says that a program which ended well and wrote %s wrote no header", async (_, decode) => {
    const read = await decoded({ decode: decode() })
    expect([read.geometry, read.frames, read.failed]).toEqual([undefined, undefined, NO_HEADER])
  })

  test("says that a program which ended well stopped inside a frame", async () => {
    const read = await decoded({ decode: gives(auOf(S16, keptSamples("s16.wav")).subarray(0, 40)) })
    expect([read.frames, read.failed]).toEqual([
      undefined,
      failed("unreadable_output", "ffmpeg ended well in the middle of a frame."),
    ])
  })

  test("says that the program gave a sample that is no number", async () => {
    const nan = gives(auOf({ rate: 44_100, channels: 1 }, floatBytes([NaN])))
    const started = performance.now()
    const read = await decoded({ decode: `${nan}; /bin/sleep 30` })
    expect(performance.now() - started).toBeLessThan(10_000)
    expect(read.failed).toEqual(failed("unreadable_output", "ffmpeg gave a sample that is infinite or no number."))
  })

  test("is refused, as past a limit of a read, on more channels than it holds", async () => {
    const many = gives(auOf({ rate: 44_100, channels: 9 }, new Uint8Array(0)))
    await expect(decoded({ decode: many })).rejects.toMatchObject({
      code: "invalid_argument",
      details: { limit_channels: 8 },
    })
  })

  test("is refused, as past a limit of a read, on a sample of a magnitude it does not hold", async () => {
    const large = gives(auOf(S16, floatBytes([0, 0, 0, 1e39])))
    await expect(decoded({ decode: large })).rejects.toMatchObject({
      code: "invalid_argument",
      message:
        "The sound has a sample of more than 3.4e38 times full scale, the most a read holds, at frame 1 of channel 1.",
      details: { limit_magnitude: MAX_SAMPLE_MAGNITUDE },
    })
  })

  test("lists as not run a sound the call's time passed in", async () => {
    const read = await decoded({ decode: `${gives()}; /bin/sleep 30`, timeoutMs: 1500 })
    expect([read.frames, read.failed, read.notRun]).toEqual([
      undefined,
      undefined,
      timeLimit("The call's time of 2 seconds passed before ffmpeg had decoded the sound to its end."),
    ])
  })

  test.each(["take", "start"] as const)("throws what %s threw as it is, whatever its code says", async (thrower) => {
    const own = new ToolError("upstream_error", "the taker's own", { details: { timeout_seconds: 1 } })
    const thrown = () => {
      throw own
    }
    await expect(decoded({ [thrower]: thrown })).rejects.toBe(own)
  })
})

describe("a call that was cancelled", () => {
  test("throws before anything is run", async () => {
    const ctx = { ...contextOf(place), signal: AbortSignal.abort() }
    const read = await decoded({ ctx }).catch((error: unknown) => error)
    expect(isAbortError(read)).toBe(true)
    expect(runsOnFile()).toEqual([])
  })

  test("throws once ffmpeg runs", async () => {
    const call = new AbortController()
    const ctx = { ...contextOf(place), signal: call.signal }
    const read = decoded({ ctx, decode: "/bin/sleep 30" }).catch((error: unknown) => error)
    await untilStarted(place, "ffmpeg")
    call.abort()
    expect(isAbortError(await read)).toBe(true)
  })
})
