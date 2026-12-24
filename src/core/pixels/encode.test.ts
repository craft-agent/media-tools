import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { Buffer } from "node:buffer"
import { isAbortError } from "../errors"
import { NEWEST, untilStarted } from "../file/file.testing"
import { failure } from "../output/output.testing"
import { createPrograms } from "../programs/call"
import { contextOf, fakeBuild, makePlace, runsOf, type Place } from "../programs/programs.testing"
import { ranOutOfTime, startTimeLimit, type TimeLimit } from "../result"
import { withScratch } from "../scratch"
import { encodeNeed, encodePicture, type Encode } from "./encode"
import { framePath, framePicture, leaveOut, printing } from "./pixels.testing"

/** The place a test runs in. */
let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => place.remove())

/** The time a test gives an encode, in milliseconds. */
const TIME_MS = 60_000

/** Encodes a file of a scratch with the place's programs, within a time and until a cancellation. */
async function encoded(encode: Encode, cancelled?: AbortSignal, time: TimeLimit = startTimeLimit(TIME_MS, cancelled)) {
  const ctx = contextOf(place)
  const programs = createPrograms({ ...ctx, signal: time.signal })
  try {
    return await withScratch(ctx, async (scratch) =>
      encodePicture(await scratch.put(Uint8Array.from([1, 2, 3])), encode, { programs, time }),
    )
  } finally {
    time.end()
  }
}

/** A fake of ffmpeg that writes a kept picture, or does what `run` says. */
const fake = (run = printing(framePath("webp-lossless.webp"))) => fakeBuild(place.bin, "ffmpeg", NEWEST, run)

/** What every run of ffmpeg starts with, and what makes the one input one. */
const BEFORE =
  "-nostdin -hide_banner -loglevel error -filter_threads 4 -filter_complex_threads 4 -threads 4 -protocol_whitelist file -f png_pipe -i /dev/fd/3"

/** A WebP without loss. */
const LOSSLESS: Encode = { format: "webp", lossless: true }

/** The failure of a run of ffmpeg, with what it says. */
const failed = (message: string, reason = "program_failed") => ({
  code: "upstream_error",
  message,
  details: { reason, program: "ffmpeg" },
})

describe("the encode of a picture", () => {
  test.each<[said: string, encode: Encode, after: string]>([
    [
      "a WebP without loss",
      LOSSLESS,
      "-frames:v 1 -c:v libwebp -pix_fmt bgra -lossless 1 -quality 75 -compression_level 4 -threads 4 -bitexact -f webp -",
    ],
    [
      "a WebP at a quality",
      { format: "webp", quality: 63 },
      "-frames:v 1 -c:v libwebp -pix_fmt bgra -lossless 0 -quality 63 -compression_level 4 -threads 4 -bitexact -f webp -",
    ],
    [
      "a JPEG with color at full resolution",
      { format: "jpeg", quantizer: 2, chroma: "full" },
      "-frames:v 1 -c:v mjpeg -pix_fmt yuvj444p -q:v 2 -threads 4 -bitexact -f mjpeg -",
    ],
    [
      "a JPEG with color at half resolution",
      { format: "jpeg", quantizer: 31, chroma: "half" },
      "-frames:v 1 -c:v mjpeg -pix_fmt yuvj420p -q:v 31 -threads 4 -bitexact -f mjpeg -",
    ],
  ])("is one run of ffmpeg whose output is the file (%s)", async (_, encode, after) => {
    fake()
    const { bytes, reported } = await encoded(encode)
    expect(Buffer.compare(bytes, framePicture("webp-lossless.webp"))).toBe(0)
    expect(reported).toEqual([])
    const runs = runsOf(place.bin, "ffmpeg").filter((run) => run.includes("/dev/fd/"))
    expect(runs).toEqual([`${BEFORE} ${after}`])
  })

  test("gives what ffmpeg said as it wrote the file, with the addresses taken out", async () => {
    fake(`echo "[libwebp @ 0x7f9a2c] said" >&2; ${printing(framePath("webp-lossless.webp"))}`)
    expect((await encoded(LOSSLESS)).reported).toEqual(["[libwebp @ 0x*] said"])
  })

  test.each<[format: "webp" | "jpeg", muxer: string, encoder: string]>([
    ["webp", "webp", "libwebp"],
    ["jpeg", "mjpeg", "mjpeg"],
  ])("needs of a build what the run of a %s does, and what its PNG does", (format, muxer, encoder) => {
    expect(encodeNeed(format)).toEqual({
      program: "ffmpeg",
      inputProtocols: ["file"],
      outputProtocols: ["pipe"],
      demuxers: ["png_pipe"],
      muxers: [muxer],
      encoders: [encoder],
      filters: ["scale"],
      decodedCodecs: ["png"],
      options: ["bitexact"],
    })
  })
})

describe("an encode that gives no file", () => {
  test("is refused where ffmpeg is missing", async () => {
    expect(await failure(encoded(LOSSLESS))).toMatchObject({
      code: "not_found",
      message: expect.stringContaining("ffmpeg is in no directory of PATH that is searched."),
      details: { reason: "program_missing", program: "ffmpeg" },
    })
  })

  test("is refused where the build has no libwebp", async () => {
    fake()
    leaveOut(place.bin, { list: "encoders", name: "libwebp" })
    expect(await failure(encoded(LOSSLESS))).toMatchObject({
      code: "not_found",
      message: "This build of ffmpeg (9.1) lacks encoder libwebp.",
      details: { reason: "build_lacks", program: "ffmpeg", lacks: ["encoder libwebp"] },
    })
    expect(runsOf(place.bin, "ffmpeg").filter((run) => run.includes("/dev/fd/"))).toEqual([])
  })

  test.each<[said: string, run: string, message: string, reason: string]>([
    ["a bad exit", "echo secret >&2; exit 4", "ffmpeg ended with exit 4, so no file was written.", "program_failed"],
    ["a signal", "kill -TERM $$", "ffmpeg was stopped by SIGTERM, so no file was written.", "program_failed"],
    ["nothing written", "exit 0", "ffmpeg wrote nothing, so no file was written.", "unreadable_output"],
    [
      "more than an image file has",
      "exec /usr/bin/head -c 268435457 /dev/zero",
      "ffmpeg wrote more than the 268,435,456 bytes the file of an image may take, so no file was written.",
      "unreadable_output",
    ],
  ])(
    "fails with what happened, in a sentence that holds nothing ffmpeg printed (%s)",
    async (_, run, message, reason) => {
      fake(run)
      const error = await failure(encoded(LOSSLESS))
      expect(error).toMatchObject(failed(message, reason))
      expect((error as Error).message).toBe(message)
    },
  )

  test.each<[said: string, run: string, message: string, reason: string]>([
    ["a bad exit", "exit 1", "ffmpeg ended with exit 1, so no file was written.", "program_failed"],
    ["a signal", "kill -TERM $$", "ffmpeg was stopped by SIGTERM, so no file was written.", "program_failed"],
    ["nothing written", "exit 0", "ffmpeg wrote nothing, so no file was written.", "unreadable_output"],
  ])("carries what ffmpeg said under its details (%s)", async (_, run, message, reason) => {
    fake(`echo "first line" >&2; echo "second line" >&2; ${run}`)
    const error = await failure(encoded(LOSSLESS))
    expect(error).toMatchObject({ code: "upstream_error", message })
    expect((error as { details: unknown }).details).toStrictEqual({
      reason,
      program: "ffmpeg",
      reported: ["first line", "second line"],
    })
  })

  test("carries no list where ffmpeg said nothing", async () => {
    fake("exit 1")
    const error = await failure(encoded(LOSSLESS))
    expect((error as { details: unknown }).details).toStrictEqual({ reason: "program_failed", program: "ffmpeg" })
  })

  test("gives its cancellation where the call is cancelled", async () => {
    fake("exec /bin/sleep 30")
    const cancelled = new AbortController()
    const run = failure(encoded(LOSSLESS, cancelled.signal))
    await untilStarted(place, "ffmpeg")
    cancelled.abort()
    expect(isAbortError(await run)).toBe(true)
  })

  test("throws what the run threw where the call's time passed, for the caller to word", async () => {
    fake("exec /bin/sleep 30")
    const time = startTimeLimit(2_000)
    const error = await failure(encoded(LOSSLESS, undefined, time))
    expect(ranOutOfTime(error, time)).toBe(true)
  })
})
