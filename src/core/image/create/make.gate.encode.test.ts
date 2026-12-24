import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { gateRefusal } from "../../../entry/gate"
import { NEWEST, putBytes } from "../../file/file.testing"
import { framePicture, leaveOut, type Without } from "../../pixels/pixels.testing"
import { fakeBuild, runsOf } from "../../programs/programs.testing"
import { imageCreate } from "../create"
import { folders, makeCreatePlace, putSource, type CreatePlace } from "./create.testing"
import { createImage } from "./make"

/** The place a test runs in. */
let place: CreatePlace

beforeEach(() => {
  place = makeCreatePlace()
})

afterEach(() => place.remove())

/** What the gate refuses a call with, or nothing where it may go on. */
const gated = (args: Record<string, unknown>) => gateRefusal(imageCreate, args, place.ctx())

/** What the call itself fails with, without the gate before it. */
const called = (args: Parameters<typeof createImage>[0]) =>
  createImage(args, place.ctx()).catch((error: unknown) => error)

/** A call for a WebP and one for a JPEG. */
const WEBP = { format: "webp", lossless: true } as const
const JPEG = { format: "jpeg", quantizer: 5, chroma: "full" } as const

/** A fake of ffmpeg, whose build holds what writing needs, and no fake of ffprobe. */
const fakeFfmpeg = () => fakeBuild(place.bin, "ffmpeg", NEWEST)

/** The same with a fake of ffprobe beside it. */
function fakeBoth(): void {
  fakeBuild(place.bin, "ffprobe", NEWEST)
  fakeFfmpeg()
}

/** A refusal for a program that is missing. */
const missing = (program: string) => ({ code: "not_found", details: { reason: "program_missing", program } })

/** A refusal for a build of ffmpeg that lacks what is named. */
const lacking = (...lacks: string[]) => ({
  code: "not_found",
  details: { reason: "build_lacks", program: "ffmpeg", lacks },
})

describe("a call for a file ffmpeg writes that cannot run is refused before anyone is asked", () => {
  // What writes the file is asked for first, then what reads it back, ffprobe before ffmpeg.
  test("for a PNG source with no program, naming ffmpeg, which writes the file", async () => {
    expect(await gated({ path: putSource(place, "tones"), ...WEBP })).toMatchObject(missing("ffmpeg"))
  })

  test("with ffmpeg alone, naming ffprobe, which reads the file back", async () => {
    fakeFfmpeg()
    expect(await gated({ path: putSource(place, "tones"), ...WEBP })).toMatchObject(missing("ffprobe"))
  })

  test("for a JPEG source with no program, naming ffprobe, which the source's read asks for first", async () => {
    const path = putBytes(place, "photo.jpg", framePicture("jpeg-420.jpg"))
    expect(await gated({ path, ...WEBP })).toMatchObject(missing("ffprobe"))
  })

  test.each<[said: string, args: typeof WEBP | typeof JPEG, without: Without, lacks: string]>([
    ["no libwebp", WEBP, { list: "encoders", name: "libwebp" }, "encoder libwebp"],
    ["no muxer of a JPEG", JPEG, { list: "muxers", name: "mjpeg" }, "muxer mjpeg"],
    ["no encoder of a JPEG", JPEG, { list: "encoders", name: "mjpeg" }, "encoder mjpeg"],
    ["no filter that changes a layout", JPEG, { list: "filters", name: "scale" }, "filter scale"],
    ["no option that keeps a file plain", WEBP, { list: "options", name: "bitexact" }, "option bitexact"],
  ])("for a build with %s, by the gate and by the call alike", async (_, args, without, lacks) => {
    fakeBoth()
    leaveOut(place.bin, without)
    const path = putSource(place, "tones")
    const call = { path, ...args, operations: [{ op: "flatten" as const, color: "#000000" }] }
    expect(await gated(call)).toMatchObject(lacking(lacks))
    expect(await called(call)).toMatchObject(lacking(lacks))
    expect(folders(place)).toEqual([])
    expect(runsOf(place.bin, "ffmpeg").filter((run) => run.includes("/dev/fd/"))).toEqual([])
  })

  test.each<[said: string, args: typeof WEBP | typeof JPEG, without: Without, lacks: string]>([
    ["no decoder of a WebP", WEBP, { list: "codecs", name: "webp" }, "decoder for codec webp"],
    ["no demuxer of a JPEG", JPEG, { list: "demuxers", name: "jpeg_pipe" }, "demuxer jpeg_pipe"],
  ])("for a build that writes the format and cannot read it back, with %s", async (_, args, without, lacks) => {
    fakeBoth()
    leaveOut(place.bin, without)
    expect(await gated({ path: putSource(place, "tones"), ...args })).toMatchObject(lacking(lacks))
    expect(folders(place)).toEqual([])
  })

  test("for an encoding that cannot be executed, before anything is opened, as the call itself refuses it", async () => {
    const refusal = {
      code: "invalid_argument",
      message: "A JPEG needs `quantizer`: none is assumed.",
      details: { argument: "quantizer" },
    }
    expect(await gated({ path: "none.png", format: "jpeg", chroma: "full" })).toMatchObject(refusal)
    expect(await called({ path: "none.png", format: "jpeg", chroma: "full" })).toMatchObject(refusal)
  })
})

describe("a call for a file ffmpeg writes that can run goes on", () => {
  test.each([WEBP, JPEG])("with both programs, neither of which is run on a file (%o)", async (args) => {
    fakeBoth()
    expect(await gated({ path: putSource(place, "tones"), ...args })).toBeUndefined()
    const runs = [...runsOf(place.bin, "ffprobe"), ...runsOf(place.bin, "ffmpeg")]
    expect(runs.filter((run) => run.includes("/dev/fd/"))).toEqual([])
    expect(folders(place)).toEqual([])
  })
})
