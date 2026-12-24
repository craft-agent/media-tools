import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test"
import { Buffer } from "node:buffer"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { deflateSync } from "node:zlib"
import { gateRefusal } from "../../../entry/gate"
import { NEWEST, be, bytesOf, fixture, putBytes } from "../../file/file.testing"
import * as judged from "../../judged"
import { chunk, fakeFrame, framePicture, png } from "../../pixels/pixels.testing"
import { fakeBuild, printed, runsOf } from "../../programs/programs.testing"
import type { ToolContext } from "../../tool"
import { imageCreate } from "../create"
import { folders, makeCreatePlace, putSource, refusal, type CreatePlace } from "./create.testing"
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

/** What the gate refuses a call with, or nothing where it may go on. */
const gated = (args: Record<string, unknown>, ctx: ToolContext = place.ctx()) =>
  gateRefusal(imageCreate, { format: "png", ...args }, ctx)

/** A JPEG in the working directory, with no fake of any program. */
const putJpeg = () => putBytes(place, "photo.jpg", framePicture("jpeg-420.jpg"))

/** A PNG whose header gives a size, whatever its picture data holds. */
function putSized(width: number, height: number): string {
  const header = bytesOf(be(width, 4), be(height, 4), 8, 6, 0, 0, 0)
  const data = deflateSync(new Uint8Array(0))
  const file = png([chunk("IHDR", header), chunk("IDAT", data), chunk("IEND", new Uint8Array(0))])
  return putBytes(place, "sized.png", file)
}

/** A fake of ffmpeg one of whose lists holds no line that names `what`. */
function fakeWithout(list: "muxers" | "codecs", what: string): void {
  const script = fakeBuild(place.bin, "ffmpeg", NEWEST)
  const shortened = join(place.bin, `${list}.txt`)
  const kept = printed(NEWEST, list)
    .split("\n")
    .filter((line) => !line.includes(what))
  writeFileSync(shortened, kept.join("\n"))
  const listing = `if [ "$2" = "-${list}" ]; then /bin/cat "${shortened}"; exit 0; fi`
  writeFileSync(script, readFileSync(script, "utf8").replace("#!/bin/sh\n", `#!/bin/sh\n${listing}\n`))
}

/** What a call is refused with whose build of ffmpeg lacks what is named. */
const lacking = (...lacks: string[]) => ({
  code: "not_found",
  details: { reason: "build_lacks", program: "ffmpeg", lacks },
})

describe("a call that cannot run is refused before anyone is asked", () => {
  test("for operations that cannot be executed", async () => {
    expect(await gated({ path: "none.png", operations: [{ op: "crop" }] })).toMatchObject({
      code: "invalid_argument",
      message: "Operation 1 (crop) needs `x`.",
    })
  })

  test("for an output directory that does not qualify", async () => {
    const path = putSource(place, "tones")
    const ctx = place.ctx({ options: { output_dir: place.root } })
    expect(await gated({ path }, ctx)).toMatchObject({
      code: "forbidden",
      details: { setting: "output_dir", reason: "home" },
    })
  })

  test("for a source that is no image", async () => {
    const path = putBytes(place, "tone.png", fixture("tone.wav"))
    expect(await gated({ path })).toMatchObject({ code: "invalid_argument", details: { kind: "wav" } })
  })

  test("for a source that is not there", async () => {
    expect(await gated({ path: "none.png" })).toMatchObject({ code: "not_found" })
  })

  test.each<[width: number, height: number, said: string, details: Record<string, number>]>([
    [40_000, 10, "The image has a side of more than 32,767 pixels, the longest a read holds.", { limit_side: 32_767 }],
    [
      8_000,
      6_001,
      "The image has more than 48,000,000 pixels, the most a read holds whole.",
      { limit_pixels: 48_000_000 },
    ],
  ])("for a picture of %d by %d pixels, past a limit of an image", async (width, height, message, details) => {
    expect(await gated({ path: putSized(width, height) })).toMatchObject({
      code: "invalid_argument",
      message,
      details,
    })
  })

  test.each<[name: string, bytes: Uint8Array, said: string]>([
    ["bad.png", png([chunk("IEND", new Uint8Array(0))]), "The file starts as a PNG does"],
    ["bad.jpg", Uint8Array.from(Buffer.from("ffd8ffd9", "hex")), "The file starts as JPEG does"],
  ])("for a header that does not fit its file, as the call refuses it (%s)", async (name, bytes, said) => {
    const path = putBytes(place, name, bytes)
    const called = await createImage({ path, format: "png" }, place.ctx()).catch((error: unknown) => error)
    expect((called as Error).message).toStartWith(said)
    expect(await gated({ path })).toMatchObject({ code: "invalid_argument", message: (called as Error).message })
  })

  test("for a JPEG with no program, naming ffprobe", async () => {
    expect(await gated({ path: putJpeg() })).toMatchObject({
      code: "not_found",
      details: { reason: "program_missing", program: "ffprobe" },
    })
  })

  test("for a JPEG with ffprobe alone, naming ffmpeg", async () => {
    fakeFrame(place.bin, "jpeg-420.jpg", { decode: false })
    expect(await gated({ path: putJpeg() })).toMatchObject({
      code: "not_found",
      details: { reason: "program_missing", program: "ffmpeg" },
    })
  })

  test("for a build that lacks what the frame's run needs", async () => {
    fakeFrame(place.bin, "jpeg-420.jpg", { decode: false })
    fakeWithout("muxers", "rawvideo")
    const path = putJpeg()
    expect(await gated({ path })).toMatchObject(lacking("muxer rawvideo"))
    expect(await refusal(place, { path })).toMatchObject(lacking("muxer rawvideo"))
    expect(folders(place)).toEqual([])
  })

  test("for a build with no decoder of the codec a kind usually holds, and for that kind alone", async () => {
    fakeFrame(place.bin, "jpeg-420.jpg", { decode: false })
    fakeWithout("codecs", "mjpeg")
    expect(await gated({ path: putJpeg() })).toMatchObject(lacking("decoder for codec mjpeg"))
    for (const name of ["gif.gif", "webp-lossy.webp"]) {
      expect(await gated({ path: putBytes(place, name, framePicture(name)) })).toBeUndefined()
    }
  })
})

describe("a call that can run goes on", () => {
  test("for a PNG with no program", async () => {
    expect(await gated({ path: putSource(place, "tones") })).toBeUndefined()
    expect(folders(place)).toEqual([])
  })

  test("for a JPEG with both programs, neither of which is run on the file", async () => {
    fakeFrame(place.bin, "jpeg-420.jpg")
    expect(await gated({ path: putJpeg() })).toBeUndefined()
    const runs = [...runsOf(place.bin, "ffprobe"), ...runsOf(place.bin, "ffmpeg")]
    expect(runs.filter((run) => run.includes("/dev/fd/"))).toEqual([])
  })
})

/** Has every file a call opens say when it is closed, and gives whether each was, in the order they were opened. */
function watchOpened(): { closed: boolean }[] {
  const open = judged.openJudged
  const opened: { closed: boolean }[] = []
  spyOn(judged, "openJudged").mockImplementation(async (...args) => {
    const file = await open(...args)
    const one = { closed: false }
    opened.push(one)
    return {
      ...file,
      async close() {
        one.closed = true
        await file.close()
      },
    }
  })
  return opened
}

describe("the source of a call the gate has answered", () => {
  test.each<[name: string, put: () => string]>([
    ["refused as no image", () => putBytes(place, "tone.png", fixture("tone.wav"))],
    ["refused by its header", () => putSized(40_000, 10)],
    ["let through", () => putSource(place, "tones")],
  ])("is held open no longer (%s)", async (_, put) => {
    const path = put()
    const opened = watchOpened()
    await gated({ path })
    expect(opened).toEqual([{ closed: true }])
  })
})
