import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { ToolError } from "../errors"
import { makePlace, runsOf, type Place } from "../programs/programs.testing"
import { fakeFfprobe, fixture, put, putBytes } from "./file.testing"
import { read, refusal } from "./read.testing"
import { PICTURE_NOTE, type FilePicture } from "./schemas"

let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => place.remove())

describe("what probe gives of a picture", () => {
  test("is its kind, its size and what its header says, with no program", async () => {
    const path = put(place, "still.png")
    expect(await read(place, { path })).toEqual({
      report_version: 1,
      method: "probe",
      path,
      kind: "png",
      size_bytes: 254,
      picture: {
        width: 20,
        height: 12,
        bits: 8,
        color: "rgba",
        interlaced: false,
        transparency: "alpha_channel",
        frames: 1,
      },
      reported: [],
      programs: [],
      failed: [],
      not_run: [],
      note: PICTURE_NOTE,
    })
  })

  test("runs no program, also where one is there", async () => {
    fakeFfprobe(place, "clip.mp4")
    for (const name of ["still.png", "still.jpg", "animated.gif", "animated.webp", "icons.ico", "mark.svg"]) {
      const result = await read(place, { path: put(place, name) })
      expect([name, result.programs, result.not_run]).toEqual([name, [], []])
    }
    expect(runsOf(place.bin, "ffprobe")).toEqual([])
  })

  test("is the size and the frames of an animated WebP, which no build of ffprobe reads", async () => {
    const result = await read(place, { path: put(place, "animated.webp") })
    expect(result).toMatchObject({ kind: "webp", size_bytes: 1704 })
    expect(result.picture).toEqual({
      width: 20,
      height: 12,
      coding: "lossy",
      transparency: "alpha_channel",
      frames: 5,
      animation: { loop_count: 0, seconds: 1, shortest_frame_seconds: 0.2, longest_frame_seconds: 0.2 },
    })
  })

  test("is the frames and the time of an animation of each kind", async () => {
    const animated = async (name: string) => {
      const { picture } = await read(place, { path: put(place, name) })
      return [picture?.frames, picture?.animation]
    }
    const fifths = { seconds: 1, shortest_frame_seconds: 0.2, longest_frame_seconds: 0.2 }
    expect(await animated("animated.gif")).toEqual([5, { loop_count: 0, ...fifths }])
    expect(await animated("animated.png")).toEqual([
      3,
      { loop_count: 2, seconds: 0.3, shortest_frame_seconds: 0.1, longest_frame_seconds: 0.1 },
    ])
    expect(await animated("still.gif")).toEqual([1, undefined])
  })

  test("is how each picture can hold transparency", async () => {
    const held: Readonly<Record<string, string>> = {
      "rgb.png": "none",
      "rgb-trns.png": "color",
      "palette-trns.png": "palette",
      "graya16.png": "alpha_channel",
      "clear.gif": "color",
      "alpha.webp": "alpha_channel",
      "still.jpg": "none",
    }
    for (const [name, transparency] of Object.entries(held)) {
      const { picture } = await read(place, { path: put(place, name) })
      expect([name, picture?.transparency]).toEqual([name, transparency])
    }
  })

  test("is a JPEG's frame header, with its orientation and the size as shown", async () => {
    const { picture } = await read(place, { path: put(place, "still.jpg") })
    expect(picture).toEqual({
      width: 20,
      height: 12,
      bits: 8,
      components: 3,
      process: "baseline",
      sampling: ["2x2", "1x1", "1x1"],
      orientation: { mirror: false, turn: 0 },
      shown: { width: 20, height: 12 },
      transparency: "none",
      frames: 1,
    })
  })

  test("is each image of an ICO, and how many its directory counts", async () => {
    const path = put(place, "icons.ico")
    const images: NonNullable<FilePicture["images"]> = [
      { width: 16, height: 16, stored_as: "png", bits_per_pixel: 32, transparency: "alpha_channel" },
      { width: 32, height: 32, stored_as: "bitmap", bits_per_pixel: 32, transparency: "alpha_channel" },
    ]
    expect((await read(place, { path })).picture).toEqual({ image_count: 2, images })
    const first = await read(place, { path, limit: 1 })
    expect(first.picture).toEqual({ image_count: 2, images: [images[0]] })
    expect(first.cut).toEqual({ images: 1 })
  })

  test("is what the root element of an SVG writes of its size, as text", async () => {
    const result = await read(place, { path: put(place, "mark.svg") })
    expect(result).toMatchObject({ kind: "svg", size_bytes: 261 })
    expect(result.picture).toEqual({ root: { width: "20mm", height: "12mm", view_box: "0 0 20 12" } })
    const bare = await read(place, { path: putBytes(place, "bare.svg", '<svg xmlns="http://www.w3.org/2000/svg"/>') })
    expect(bare.picture).toEqual({
      root: {
        absent: {
          width: "The root element writes no `width`.",
          height: "The root element writes no `height`.",
          view_box: "The root element writes no `viewBox`.",
        },
      },
    })
  })

  test("is told by its bytes, whatever the file is named", async () => {
    const result = await read(place, { path: put(place, "still.png", "clip.mp4") })
    expect(result).toMatchObject({ kind: "png", picture: { width: 20, height: 12 } })
  })
})

describe("a picture whose header does not fit its file", () => {
  test("is refused, naming what is wrong, and nothing of it is given", async () => {
    const whole = fixture("animated.gif")
    const error = await refusal(place, { path: putBytes(place, "cut.gif", whole.subarray(0, 400)) })
    expect(error).toBeInstanceOf(ToolError)
    expect(error).toMatchObject({ code: "invalid_argument" })
    expect((error as ToolError).message).toStartWith(
      "The file starts as GIF does and does not go on as one, so nothing of it is read.",
    )
  })
})
