import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test"
import { performance } from "node:perf_hooks"
import { isAbortError } from "../../errors"
import { abortError } from "../../exec"
import { fixture, putBytes, untilStarted } from "../../file/file.testing"
import { pngOf } from "../../pixels/pixels.testing"
import * as write from "../../pixels/write"
import * as alpha from "../alpha"
import * as flatten from "../edit/flatten"
import { folders, makeCreatePlace, putFrame, putSource, refusal, type CreatePlace } from "./create.testing"
import { createImage } from "./make"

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
  message: `The call's time of ${seconds} seconds passed before the image was written, so nothing was written.`,
  details: { reason: "time_limit", timeout_seconds: seconds },
})

/** What a direct call of the whole, with a time of its own, fails with. */
const failedIn = (args: { path: string; operations?: { op: "flatten"; color: string }[] }, timeoutMs?: number) =>
  createImage({ format: "png", ...args }, place.ctx(), timeoutMs).catch((error: unknown) => error)

/** An operation that can be listed any number of times. */
const FLATTEN = { op: "flatten", color: "#000000" } as const

/** A jump of the clock, in milliseconds, past any time a call has. */
const PAST_ANY_TIME_MS = 3_600_000

/** Makes the next call of a function of a module jump the clock of the call past any time a call has. */
function passAt<Module extends object, Name extends keyof Module>(module: Module, name: Name): void {
  const real = module[name] as (...args: unknown[]) => unknown
  const now = performance.now.bind(performance)
  let skipped = 0
  spyOn(performance, "now").mockImplementation(() => now() + skipped)
  spyOn(module, name as never).mockImplementation(((...args: unknown[]) => {
    skipped = PAST_ANY_TIME_MS
    return real(...args)
  }) as never)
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

describe("an operation the picture refuses", () => {
  test.each<[said: string, operations: unknown[]]>([
    ["crop", [{ op: "crop", x: 8, y: 0, width: 2, height: 2 }]],
    ["fit", [{ op: "fit", mode: "pad", width: 4, height: 4, place: "middle", fill: "transparent" }]],
  ])("is told, and leaves no folder (%s)", async (op, operations) => {
    const path = putSource(place, "tones")
    const error = await refusal(place, { path, operations })
    expect(error).toMatchObject({ code: "invalid_argument", details: { operation: 1 } })
    expect((error as Error).message).toStartWith(`Operation 1 (${op}): `)
    expect(folders(place)).toEqual([])
  })

  test("is a trim of a picture in which nothing shows", async () => {
    const path = putBytes(place, "empty.png", pngOf({ width: 2, height: 2, data: new Uint8Array(16) }))
    expect(await refusal(place, { path, operations: [{ op: "trim" }] })).toMatchObject({
      code: "invalid_argument",
      message: "Operation 1 (trim): Every pixel of the picture is fully transparent, so there is no box to trim it to.",
    })
    expect(folders(place)).toEqual([])
  })
})

describe("a source that is no image", () => {
  test.each<[name: string, bytes: Uint8Array | string, said: string]>([
    ["icons.ico", fixture("icons.ico"), "ICO"],
    ["mark.svg", fixture("mark.svg"), "SVG"],
    ["tone.wav", fixture("tone.wav"), "WAV"],
  ])("is refused by its bytes, whatever it is named (%s)", async (name, bytes, said) => {
    const path = putBytes(place, `${name}.png`, bytes)
    const error = await refusal(place, { path })
    expect(error).toMatchObject({ code: "invalid_argument", details: { kind: said.toLowerCase() } })
    expect((error as Error).message).toStartWith(
      `The file is ${said}, and an image is written from PNG, JPEG, GIF or WebP alone.`,
    )
    expect(folders(place)).toEqual([])
  })
})

describe("a frame that does not decode", () => {
  test("fails the call with the reason and what ffmpeg said, and leaves no folder", async () => {
    const path = putFrame(place, "jpeg-420.jpg", { decode: 'echo "no frame here" >&2; exit 1' })
    expect(await refusal(place, { path })).toMatchObject({
      code: "upstream_error",
      message: "The picture's pixels could not be read, so nothing was written. ffmpeg ended with exit 1.",
      details: { reason: "program_failed", program: "ffmpeg", reported: ["no frame here"] },
    })
    expect(folders(place)).toEqual([])
  })
})

describe("a call that fails while its file is measured", () => {
  test("has named no file, and leaves no folder", async () => {
    const path = putSource(place, "tones")
    spyOn(alpha, "measureAlpha").mockImplementation(() => {
      throw new Error("The measure failed.")
    })
    expect(await refusal(place, { path })).toBeInstanceOf(Error)
    expect(folders(place)).toEqual([])
  })
})

describe("a call whose time passes", () => {
  test("before anything is read writes nothing", async () => {
    const path = putSource(place, "tones")
    expect(await failedIn({ path }, 0)).toMatchObject(outOfTime(0))
    expect(folders(place)).toEqual([])
  })

  test("while a program runs writes nothing", async () => {
    const path = putFrame(place, "jpeg-420.jpg", { decode: "exec /bin/sleep 30" })
    expect(await failedIn({ path }, 2_000)).toMatchObject(outOfTime(2))
    expect(folders(place)).toEqual([])
  })

  test("between two operations writes nothing, and runs no further one", async () => {
    const path = putSource(place, "tones")
    passAt(flatten, "flattened")
    expect(await failedIn({ path, operations: [FLATTEN, FLATTEN] })).toMatchObject(outOfTime(300))
    expect(flatten.flattened).toHaveBeenCalledTimes(1)
    expect(folders(place)).toEqual([])
  })

  test("while the file is encoded writes nothing", async () => {
    const path = putSource(place, "tones")
    passAt(write, "writePng")
    expect(await failedIn({ path })).toMatchObject(outOfTime(300))
    expect(folders(place)).toEqual([])
  })

  test("and stops a step by its signal is told as the call's time, never as a cancellation", async () => {
    const path = putSource(place, "tones")
    spyOn(write, "writePng").mockImplementation(async (_, signal) => {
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
    const path = putSource(place, "tones")
    const cancelled = new AbortController()
    cancelled.abort()
    expect(isAbortError(await refusal(place, { path }, place.ctx({ signal: cancelled.signal })))).toBe(true)
    expect(folders(place)).toEqual([])
  })

  test("while a program runs gives its cancellation and writes nothing", async () => {
    const path = putFrame(place, "jpeg-420.jpg", { decode: "exec /bin/sleep 30" })
    const cancelled = new AbortController()
    const run = refusal(place, { path }, place.ctx({ signal: cancelled.signal }))
    await untilStarted(place, "ffmpeg")
    cancelled.abort()
    expect(isAbortError(await run)).toBe(true)
    expect(folders(place)).toEqual([])
  })

  test("between two operations gives its cancellation, runs no further one and writes nothing", async () => {
    const path = putSource(place, "tones")
    const cancelled = new AbortController()
    const flattened = spyOn(flatten, "flattened")
    const ctx = place.ctx({ signal: cancelled.signal })
    const run = refusal(place, { path, operations: [FLATTEN, FLATTEN] }, ctx)
    onceCalled(flattened, run, () => cancelled.abort())
    expect(isAbortError(await run)).toBe(true)
    expect(flattened).toHaveBeenCalledTimes(1)
    expect(folders(place)).toEqual([])
  })
})
