import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test"
import { join } from "node:path"
import { performance } from "node:perf_hooks"
import { isAbortError } from "../../errors"
import { abortError } from "../../exec"
import { untilStarted } from "../../file/file.testing"
import * as write from "../../samples/wav/write"
import * as fade from "../edit/fade"
import { fakeFfmpeg, fakeProbe, putFlac, putWav, soundSection, writes } from "../read.testing"
import { folders, makeCreatePlace, refusal, type CreatePlace } from "./create.testing"
import { createAudio } from "./make"
import type { AudioCreateInput } from "./schemas"

/** The place a test runs in. */
let place: CreatePlace

beforeEach(() => {
  place = makeCreatePlace()
})

afterEach(() => {
  mock.restore()
  place.remove()
})

/** What a call whose time passed before its file was written fails with. */
const outOfTime = (seconds: number) => ({
  code: "upstream_error",
  message: `The call's time of ${seconds} seconds passed before the sound was written, so nothing was written.`,
  details: { reason: "time_limit", timeout_seconds: seconds },
})

/** What a result says of an ffprobe that is nowhere. */
const NO_FFPROBE =
  "ffprobe is in no directory of PATH that is searched. A person installs it, or names it with the ffprobe_path setting."

/** What a direct call of the whole, with a time of its own, fails with. */
const failedIn = (args: Pick<AudioCreateInput, "path" | "operations">, timeoutMs?: number) =>
  createAudio({ format: "wav", stored: "floating", ...args }, place.ctx(), timeoutMs).catch((error: unknown) => error)

/** Puts a sound of a WAV the package reads. */
const put = () => putWav(place, [0.5, -0.5, 0.25, -0.25])

/** An operation that can be listed any number of times. */
const FADE = { op: "fade", direction: "in", unit: "samples", length: 2, curve: "linear" } as const

/** Puts fakes of which ffmpeg does `run`, a line of shell, and gives a FLAC they are run on. */
function putDecoded(run: string): string {
  fakeProbe(place)
  fakeFfmpeg(place, run)
  return putFlac(place)
}

/** A jump of the clock, in milliseconds, past any time a call has. */
const PAST_ANY_TIME_MS = 3_600_000

/** Makes the next fade jump the clock of the call past any time a call has. */
function passAtFade(): void {
  const real = fade.faded
  const now = performance.now.bind(performance)
  let skipped = 0
  spyOn(performance, "now").mockImplementation(() => now() + skipped)
  spyOn(fade, "faded").mockImplementation((...args) => {
    skipped = PAST_ANY_TIME_MS
    return real(...args)
  })
}

/** Does `act` on the first turn of the loop that finds a spied function called, while a call is still running. */
function onceCalled(spy: { mock: { calls: unknown[] } }, run: Promise<unknown>, act: () => void): void {
  let settled = false
  void run.finally(() => (settled = true))
  const look = () => {
    if (spy.mock.calls.length > 0) act()
    else if (!settled) setImmediate(look)
  }
  setImmediate(look)
}

/** A length in samples no array of the call's own sound or of a program's run has. */
const DECODED_SAMPLES = 1237

/** A sound whose reading fails at the run: how it is put into the place, and what fails the call of the sound itself. */
type Unread = {
  put: () => string
  /** The length in samples of the arrays the runtime gives no memory for, where it lacks some. */
  short?: number
  code: string
  message: string
  details: Record<string, unknown>
}

/** What the sentence of a sound whose samples could not be read starts with. */
const UNREAD_SENTENCE = "The sound's samples could not be read, so nothing was written."

/** Each way the reading of a sound fails at the run. */
const UNREAD: [said: string, unread: Unread][] = [
  [
    "a decoding that fails",
    {
      put: () => putDecoded('echo "no sound here" >&2; exit 1'),
      code: "upstream_error",
      message: `${UNREAD_SENTENCE} ffmpeg ended with exit 1.`,
      details: { reason: "program_failed", program: "ffmpeg", reported: ["no sound here"] },
    },
  ],
  [
    "a program that is missing",
    {
      put: () => putFlac(place),
      code: "not_found",
      message: `${UNREAD_SENTENCE} ${NO_FFPROBE}`,
      details: { reason: "program_missing", program: "ffprobe" },
    },
  ],
  [
    "a build with no decoder of its codec",
    {
      put: () => {
        fakeProbe(place, [soundSection(0, { codec_name: "zzz" })])
        fakeFfmpeg(place, "exit 1")
        return putFlac(place)
      },
      code: "not_found",
      message: `${UNREAD_SENTENCE} This build of ffmpeg (9.1) lacks decoder for codec zzz.`,
      details: { reason: "build_lacks", program: "ffmpeg", lacks: ["decoder for codec zzz"] },
    },
  ],
  [
    "a file of two sound streams and no `stream`",
    {
      put: () => {
        fakeProbe(place, [soundSection(0), soundSection(1)])
        fakeFfmpeg(place, "exit 1")
        return putFlac(place)
      },
      code: "invalid_argument",
      message: "The file holds 2 sound streams, at 0 and 1, and the call names none: `stream` says which.",
      details: { streams: [0, 1] },
    },
  ],
  [
    "no room for the sound",
    {
      put: () => {
        const samples = new Array<number>(DECODED_SAMPLES).fill(0.5)
        fakeProbe(place)
        fakeFfmpeg(place, writes(place, samples, { rate: 8000, channels: 1 }))
        return putFlac(place)
      },
      short: DECODED_SAMPLES,
      code: "upstream_error",
      message: "The runtime gave no memory for 1,237 samples at once, which take 9,896 bytes.",
      details: { samples: DECODED_SAMPLES, bytes: 9896 },
    },
  ],
]

/** Runs `use` in a runtime that gives no memory for an array of so many samples, and any other as it does. */
async function withoutRoomFor<Given>(samples: number, use: () => Promise<Given>): Promise<Given> {
  const real = globalThis.Float64Array
  globalThis.Float64Array = class extends real {
    constructor(...args: [length: number]) {
      if (args[0] === samples) throw new RangeError("Out of memory")
      super(...args)
    }
  } as Float64ArrayConstructor
  try {
    return await use()
  } finally {
    globalThis.Float64Array = real
  }
}

/** What a direct call fails with where the reading of one of its sounds fails in that way. */
function failedAs({ short }: Unread, args: Pick<AudioCreateInput, "path" | "operations">): Promise<unknown> {
  return short === undefined ? failedIn(args) : withoutRoomFor(short, () => failedIn(args))
}

describe("a sound that cannot be read", () => {
  test.each(UNREAD)("fails the call bare where it is the call's own: %s", async (_, unread) => {
    const { code, message, details } = unread
    const error = await failedAs(unread, { path: unread.put() })
    expect(error).toMatchObject({ code, message })
    expect((error as { details: unknown }).details).toStrictEqual(details)
    expect(folders(place)).toEqual([])
  })

  test.each(UNREAD)("fails the call with the operation that joins it: %s", async (_, unread) => {
    const { code, message, details } = unread
    const operations = [{ op: "reverse" as const }, { op: "append" as const, path: unread.put() }]
    const error = await failedAs(unread, { path: put(), operations })
    expect(error).toMatchObject({ code, message: `Operation 2 (append): ${message}` })
    expect((error as { details: unknown }).details).toStrictEqual({ operation: 2, ...details })
    expect(folders(place)).toEqual([])
  })
})

describe("a source that changed while the call ran", () => {
  /** What the failure says of the source itself. */
  const CHANGED = "A source changed while the call ran, so the call wrote no record of it."

  /** Puts a FLAC whose decoding adds a byte to the file at `changed` before it gives its samples. */
  function putChanging(changed: string): string {
    const samples = writes(place, [0.5, -0.5], { rate: 8000, channels: 1 })
    return putDecoded(`printf x >> "${changed}"; ${samples}`)
  }

  test("before an appended sound is read fails as stale, with the operation that joins it", async () => {
    const joined = put()
    const operations = [{ op: "append" as const, path: joined }]
    const error = await failedIn({ path: putChanging(joined), operations })
    expect(error).toMatchObject({ code: "stale", message: `Operation 1 (append): ${CHANGED}` })
    expect((error as { details: unknown }).details).toStrictEqual({ operation: 1 })
    expect(folders(place)).toEqual([])
  })

  test("while the call's own sound is read fails as stale, bare, when the record is made", async () => {
    const error = await failedIn({ path: putChanging(join(place.cwd, "sound.flac")) })
    expect(error).toMatchObject({ code: "stale" })
    expect((error as Error).message).toStartWith(`${CHANGED} What the call had written stays in its folder`)
    expect((error as { details: object }).details).not.toHaveProperty("operation")
  })
})

describe("a call whose time passes", () => {
  test("before anything is read writes nothing", async () => {
    expect(await failedIn({ path: put() }, 0)).toMatchObject(outOfTime(0))
    expect(folders(place)).toEqual([])
  })

  test("while a program runs writes nothing", async () => {
    const path = putDecoded("exec /bin/sleep 30")
    expect(await failedIn({ path }, 2_000)).toMatchObject(outOfTime(2))
    expect(folders(place)).toEqual([])
  })

  test("while an appended sound is decoded fails with the sentence of the call's time alone", async () => {
    const operations = [{ op: "append" as const, path: putDecoded("exec /bin/sleep 30") }]
    const error = await failedIn({ path: put(), operations }, 2_000)
    expect(error).toMatchObject(outOfTime(2))
    expect((error as { details: unknown }).details).toStrictEqual(outOfTime(2).details)
    expect(folders(place)).toEqual([])
  })

  test("between two operations writes nothing, and runs no further one", async () => {
    const path = put()
    passAtFade()
    expect(await failedIn({ path, operations: [FADE, FADE] })).toMatchObject(outOfTime(300))
    expect(fade.faded).toHaveBeenCalledTimes(1)
    expect(folders(place)).toEqual([])
  })

  test("and stops a step by its signal is told as the call's time, never as a cancellation", async () => {
    const path = put()
    spyOn(write, "writtenWav").mockImplementation(async (_sound, _store, signal) => {
      await new Promise((resolve) => signal!.addEventListener("abort", resolve))
      throw abortError(signal!)
    })
    const error = await failedIn({ path }, 500)
    expect(isAbortError(error)).toBe(false)
    expect(error).toMatchObject(outOfTime(1))
    expect(folders(place)).toEqual([])
  })
})

describe("a call that is cancelled", () => {
  test("before it starts gives its cancellation and writes nothing", async () => {
    const path = put()
    const cancelled = new AbortController()
    cancelled.abort()
    expect(isAbortError(await refusal(place, { path }, place.ctx({ signal: cancelled.signal })))).toBe(true)
    expect(folders(place)).toEqual([])
  })

  test("while a program runs gives its cancellation and writes nothing", async () => {
    const path = putDecoded("exec /bin/sleep 30")
    const cancelled = new AbortController()
    const run = refusal(place, { path }, place.ctx({ signal: cancelled.signal }))
    await untilStarted(place, "ffmpeg")
    cancelled.abort()
    expect(isAbortError(await run)).toBe(true)
    expect(folders(place)).toEqual([])
  })

  test("while an appended sound is decoded gives its cancellation and writes nothing", async () => {
    const operations = [{ op: "append", path: putDecoded("exec /bin/sleep 30") }]
    const cancelled = new AbortController()
    const run = refusal(place, { path: put(), operations }, place.ctx({ signal: cancelled.signal }))
    await untilStarted(place, "ffmpeg")
    cancelled.abort()
    expect(isAbortError(await run)).toBe(true)
    expect(folders(place)).toEqual([])
  })

  test("between two operations gives its cancellation, runs no further one and writes nothing", async () => {
    const path = put()
    const cancelled = new AbortController()
    const faded = spyOn(fade, "faded")
    const run = refusal(place, { path, operations: [FADE, FADE] }, place.ctx({ signal: cancelled.signal }))
    onceCalled(faded, run, () => cancelled.abort())
    expect(isAbortError(await run)).toBe(true)
    expect(faded).toHaveBeenCalledTimes(1)
    expect(folders(place)).toEqual([])
  })
})
