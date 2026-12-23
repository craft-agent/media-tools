import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { put, putBytes } from "../file/file.testing"
import { makePlace, runsOf, type Place } from "../programs/programs.testing"
import { fakeFfmpeg, fakeProbe, putWav, read, refusal, wavOf } from "./read.testing"

let place: Place

beforeEach(() => {
  place = makePlace()
  fakeProbe(place)
  fakeFfmpeg(place, "exit 1")
})

afterEach(() => place.remove())

/** Whether neither program was run. */
const ranNothing = () => [...runsOf(place.bin, "ffprobe"), ...runsOf(place.bin, "ffmpeg")].length === 0

describe("a file the read refuses", () => {
  test.each([
    ["rgb.png", "png", "PNG"],
    ["mark.svg", "svg", "SVG"],
  ])("is no sound: %s", async (name, kind, said) => {
    expect(await refusal(place, { path: put(place, name) })).toMatchObject({
      code: "invalid_argument",
      message: `The file is ${said}, and the read measures WAV, FLAC, MP3, AAC in ADTS, Ogg, MP4, QuickTime, Matroska or WebM alone.`,
      details: { kind },
    })
    expect(ranNothing()).toBe(true)
  })

  test("is outside the directories a call may read", async () => {
    const path = putBytes({ ...place, cwd: place.root }, "outside.wav", wavOf([0.5]))
    expect(await refusal(place, { path })).toMatchObject({ code: "forbidden" })
  })

  test("is not there", async () => {
    expect(await refusal(place, { path: "absent.wav" })).toMatchObject({ code: "not_found" })
  })

  test("is a WAV that does not fit itself, refused as its reader refuses it", async () => {
    const bytes = wavOf([0.5, -0.5])
    const path = putBytes(place, "cut.wav", bytes.subarray(0, bytes.length - 1))
    expect(await refusal(place, { path })).toMatchObject({
      code: "invalid_argument",
      message:
        "The file starts as a WAV does and does not go on as one, so none of its samples are read. The samples are said to take 4 bytes, and the file has 3 after their start.",
    })
    expect(ranNothing()).toBe(true)
  })

  test("holds more channels than a read holds", async () => {
    const path = putWav(place, new Array(9).fill(0), { channels: 9 })
    expect(await refusal(place, { path })).toMatchObject({
      code: "invalid_argument",
      details: { limit_channels: 8 },
    })
  })

  test("holds no sample", async () => {
    expect(await refusal(place, { path: putWav(place, []) })).toMatchObject({
      code: "invalid_argument",
      message: "The sound holds no sample, so there is nothing to measure.",
    })
  })

  test("holds a sample that is no number", async () => {
    const path = putWav(place, [0.5, NaN], { floating: true })
    expect(await refusal(place, { path })).toMatchObject({ code: "invalid_argument" })
  })

  test("comes with an argument the tool does not take", async () => {
    const path = putWav(place, [0.5])
    for (const args of [{ output_dir: "x" }, { method: "count" }, { path: 7 }]) {
      await expect(read(place, { path, ...args })).rejects.toMatchObject({ code: "invalid_argument" })
    }
  })
})
