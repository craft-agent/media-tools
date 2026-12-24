import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { isAbortError } from "../../errors"
import { untilStarted } from "../../file/file.testing"
import { framePath, printing } from "../../pixels/pixels.testing"
import type { ToolContext } from "../../tool"
import {
  create,
  encodes,
  fakeWriting,
  folders,
  makeCreatePlace,
  putDecoded,
  putSource,
  refusal,
  type CreatePlace,
  type FakeWriting,
} from "./create.testing"
import { createImage } from "./make"

/** The place a test runs in, with its fakes of the programs. */
let place: CreatePlace

beforeEach(() => {
  place = makeCreatePlace()
})

afterEach(() => place.remove())

/** The kept picture ffmpeg writes in a test, and the call for it. */
const KEPT = "webp-lossy.webp"
const WEBP = { format: "webp", quality: 80 } as const

/** A failure of a call whose file is not kept. */
const unkept = (message: string, reason = "unreadable_output") => ({
  code: "upstream_error",
  message,
  details: { reason, program: "ffmpeg" },
})

/** A temporary directory of the place's own, and the context of a call that uses it. */
function temporary(): { dir: string; ctx: ToolContext } {
  const dir = join(place.root, "temporary")
  if (!existsSync(dir)) mkdirSync(dir)
  const base = place.ctx()
  const runtime = { ...base.runtime!, env: { ...base.runtime!.env, TMPDIR: dir } }
  return { dir, ctx: { ...base, runtime } }
}

/** Puts the fakes into the place, and the source the kept picture is read from. */
function put(how: FakeWriting = {}): string {
  fakeWriting(place, KEPT, how)
  return putDecoded(place, KEPT)
}

describe("a file ffmpeg wrote that is not kept", () => {
  test("is of another size than the picture", async () => {
    fakeWriting(place, KEPT)
    const path = putSource(place, "tones")
    expect(await refusal(place, { path, ...WEBP })).toMatchObject(
      unkept("ffmpeg wrote a file that is no WebP of 9 by 7 pixels, so nothing was kept."),
    )
    expect(folders(place)).toEqual([])
  })

  test.each<[said: string, written: () => string]>([
    ["a PNG", () => printing(join(place.cwd, "decoded.png"))],
    ["no file of any kind", () => "echo nothing"],
    ["cut short", () => `/usr/bin/head -c 24 "${framePath(KEPT)}"`],
  ])("is no file of the format: %s", async (_, written) => {
    const path = put({ encode: written() })
    expect(await refusal(place, { path, ...WEBP })).toMatchObject(
      unkept("ffmpeg wrote a file that is no WebP of 21 by 13 pixels, so nothing was kept."),
    )
    expect(folders(place)).toEqual([])
  })

  test("is one whose encode failed", async () => {
    const path = put({ encode: "exit 1" })
    expect(await refusal(place, { path, ...WEBP })).toMatchObject(
      unkept("ffmpeg ended with exit 1, so no file was written.", "program_failed"),
    )
    expect(folders(place)).toEqual([])
  })

  test("is one whose pixels are not read back, with what was said as it was read", async () => {
    const path = put({ decode: 'echo "no frame here" >&2; exit 1' })
    const failure = unkept(
      "The written file's pixels could not be read back, so nothing was kept. ffmpeg ended with exit 1.",
      "program_failed",
    )
    expect(await refusal(place, { path, ...WEBP })).toMatchObject({
      ...failure,
      details: { ...failure.details, reported: ["no frame here"] },
    })
    expect(folders(place)).toEqual([])
  })

  test.each<[said: string, how: FakeWriting]>([
    ["encodes", { encode: "exec /bin/sleep 30" }],
    ["reads it back", { decode: "exec /bin/sleep 30" }],
  ])("is none where the call's time passes while ffmpeg %s", async (_, how) => {
    const path = put(how)
    const error = await createImage({ path, ...WEBP }, place.ctx(), 2_000).catch((thrown: unknown) => thrown)
    expect(error).toMatchObject({
      code: "upstream_error",
      message: "The call's time of 2 seconds passed before the image was written, so nothing was written.",
      details: { reason: "time_limit", timeout_seconds: 2 },
    })
    expect(folders(place)).toEqual([])
  })
})

describe("a JPEG that holds its color at another resolution than asked for", () => {
  test.each<[said: string, chroma: "full" | "half", written: string]>([
    ["half, where full was asked for", "full", "jpeg-420.jpg"],
    ["full, where half was asked for", "half", "jpeg-444.jpg"],
    ["none at all, being gray", "full", "jpeg-gray.jpg"],
  ])("is not kept: %s", async (_, chroma, written) => {
    const { dir, ctx } = temporary()
    fakeWriting(place, written)
    const path = putDecoded(place, written)
    expect(await refusal(place, { path, format: "jpeg", quantizer: 5, chroma }, ctx)).toMatchObject(
      unkept(
        "The JPEG that ffmpeg wrote holds its color at another resolution than the call asked for, so nothing was kept.",
      ),
    )
    expect(encodes(place)).toHaveLength(1)
    expect(folders(place)).toEqual([])
    expect(readdirSync(dir)).toEqual([])
  })
})

describe("the scratch of a call that has a file written", () => {
  test("lies in the temporary directory of the call, and is gone once the file is written", async () => {
    const { dir, ctx } = temporary()
    const listed = join(place.root, "listed")
    const path = put({ encode: `/bin/ls "${dir}"/scratch-* > "${listed}"; ${printing(framePath(KEPT))}` })
    await create(place, { path, ...WEBP }, ctx)
    expect(readFileSync(listed, "utf8").trim().split("\n")).toEqual(["0"])
    expect(readdirSync(dir)).toEqual([])
  })

  test("is gone after a call that failed", async () => {
    const { dir, ctx } = temporary()
    const path = put({ encode: "exit 1" })
    expect(await refusal(place, { path, ...WEBP }, ctx)).toMatchObject({ code: "upstream_error" })
    expect(encodes(place)).toHaveLength(1)
    expect(readdirSync(dir)).toEqual([])
  })

  test("is gone after a call that was cancelled while ffmpeg ran", async () => {
    const { dir, ctx } = temporary()
    const path = put({ encode: "exec /bin/sleep 30" })
    const cancelled = new AbortController()
    const run = refusal(place, { path, ...WEBP }, { ...ctx, signal: cancelled.signal })
    await untilStarted(place, "ffmpeg")
    expect(readdirSync(dir)).toHaveLength(1)
    cancelled.abort()
    expect(isAbortError(await run)).toBe(true)
    expect(readdirSync(dir)).toEqual([])
    expect(folders(place)).toEqual([])
  })
})
