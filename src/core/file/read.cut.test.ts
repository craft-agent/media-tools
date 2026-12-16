import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { makePlace, type Place } from "../programs/programs.testing"
import { MAX_RESULT_BYTES } from "../result"
import { OLDEST, fakeFfprobe, put, recorded, recordingPath } from "./file.testing"
import { read } from "./read.testing"

let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => place.remove())

/** The bytes of JSON a result takes. */
const bytesOf = (result: unknown) => new TextEncoder().encode(JSON.stringify(result)).length

/** Writes a header of `count` streams, each the video stream of a real recording, as ffprobe prints one. */
function writeStreams(count: number): string {
  const said = JSON.parse(recorded(OLDEST, "clip.mp4")) as { streams: object[]; format: object }
  const streams = Array.from({ length: count }, (_, index) => ({ ...said.streams[0], index }))
  const printed = join(place.root, "many.json")
  writeFileSync(printed, JSON.stringify({ streams, format: said.format }))
  return printed
}

/** Makes the fake ffprobe print a header of `count` streams. */
function fakeStreams(count: number): void {
  fakeFfprobe(place, "clip.mp4", `/bin/cat "${writeStreams(count)}"`)
}

describe("the lists of a result", () => {
  test("hold the first entries up to the limit, and count what is left out", async () => {
    const path = put(place, "subtitled.mkv")
    fakeFfprobe(place, "subtitled.mkv")
    const all = await read(place, { path })
    expect([all.stream_count, all.streams?.length, all.cut]).toEqual([4, 4, undefined])
    const two = await read(place, { path, limit: 2 })
    expect(two.streams?.map(({ index, type }) => [index, type])).toEqual([
      [0, "video"],
      [1, "audio"],
    ])
    expect([two.stream_count, two.cut]).toEqual([4, { streams: 2 }])
  })

  test("hold 50 entries where the call names no limit", async () => {
    const path = put(place, "clip.mp4")
    fakeStreams(60)
    const result = await read(place, { path })
    expect([result.stream_count, result.streams?.length, result.cut]).toEqual([60, 50, { streams: 10 }])
  })

  test("cut what a program said as they cut any other list", async () => {
    const path = put(place, "clip.mp4")
    const lines = Array.from({ length: 8 }, (_, index) => `line ${index}`).join("\\n")
    fakeFfprobe(place, "clip.mp4", `printf '${lines}\\n' >&2; /bin/cat "${recordingPath("clip.mp4")}"`)
    const result = await read(place, { path, limit: 3 })
    expect(result.reported).toEqual(["line 0", "line 1", "line 2"])
    expect(result.cut).toEqual({ reported: 5 })
    expect(result.streams).toHaveLength(2)
  })
})

describe("a result that would be too large", () => {
  test("stays within its bytes by losing the last streams, which are still counted", async () => {
    const path = put(place, "clip.mp4")
    fakeStreams(200)
    const result = await read(place, { path, limit: 200 })
    const kept = result.streams?.length ?? 0
    expect(bytesOf(result)).toBeLessThanOrEqual(MAX_RESULT_BYTES)
    expect(kept).toBeGreaterThan(50)
    expect(kept).toBeLessThan(200)
    expect([result.stream_count, result.cut]).toEqual([200, { streams: 200 - kept }])
    expect(result.streams?.map(({ index }) => index)).toEqual(Array.from({ length: kept }, (_, index) => index))
  })

  test("counts in one number what the limit and the bytes each left out of a list", async () => {
    const path = put(place, "clip.mp4")
    fakeStreams(200)
    const result = await read(place, { path, limit: 150 })
    const kept = result.streams?.length ?? 0
    expect(bytesOf(result)).toBeLessThanOrEqual(MAX_RESULT_BYTES)
    // Fewer than the limit are kept, so both cut the list: the limit took 50 and the bytes the rest.
    expect(kept).toBeLessThan(150)
    expect([result.stream_count, result.cut]).toEqual([200, { streams: 200 - kept }])
  })

  test("loses what a program said before it loses a stream", async () => {
    const path = put(place, "clip.mp4")
    const printed = writeStreams(100)
    const line = "x".repeat(150)
    const noisy = `i=0; while [ $i -lt 150 ]; do echo "${line} $i" >&2; i=$((i+1)); done; /bin/cat "${printed}"`
    fakeFfprobe(place, "clip.mp4", noisy)
    const result = await read(place, { path, limit: 200 })
    expect(bytesOf(result)).toBeLessThanOrEqual(MAX_RESULT_BYTES)
    expect(result.streams).toHaveLength(100)
    expect(result.reported.length).toBeLessThan(150)
    expect(result.cut).toEqual({ reported: 150 - result.reported.length })
  })
})
