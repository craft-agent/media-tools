import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { isAbortError } from "../errors"
import { contextOf, makePlace, runsOf, type Place } from "../programs/programs.testing"
import { fakeFfprobe, put } from "./file.testing"
import { probeFile } from "./probe"
import { RAN_FFPROBE, read } from "./read.testing"
import { CONTAINER_NOTE, type FileReadOutput } from "./schemas"

let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => place.remove())

/** What a result holds of the header of a video or a sound: nothing, where ffprobe did not give it. */
function headerIn(result: FileReadOutput): unknown[] {
  return [result.container, result.streams, result.stream_count].filter((part) => part !== undefined)
}

describe("probe without ffprobe", () => {
  test("still gives the kind, the size and the declared length, and lists the header as not run", async () => {
    const path = put(place, "cut.mp4")
    expect(await read(place, { path })).toEqual({
      report_version: 1,
      method: "probe",
      path,
      kind: "mp4",
      size_bytes: 2172,
      declared_bytes: 2715,
      reported: [],
      programs: [],
      failed: [],
      not_run: [
        {
          what: "container",
          reason: "program_missing",
          program: "ffprobe",
          detail:
            "ffprobe is in no directory of PATH that is searched. A person installs it, or names it with the ffprobe_path setting.",
        },
      ],
      note: CONTAINER_NOTE,
    })
  })

  test("names what the build lacks, and the build it asked", async () => {
    // The build of this fake lists no demuxer of MP3.
    const path = put(place, "tone.mp3")
    fakeFfprobe(place, "tone.mp3")
    const result = await read(place, { path })
    expect(result.not_run).toMatchObject([{ what: "container", reason: "build_lacks", lacks: ["demuxer mp3"] }])
    expect(result).toMatchObject({ kind: "mp3", size_bytes: 2430, programs: RAN_FFPROBE, failed: [] })
    expect(headerIn(result)).toEqual([])
  })
})

describe("probe with an ffprobe that gives no header", () => {
  test("lists the header as failed, and carries what the program said", async () => {
    const path = put(place, "clip.mp4")
    const said = "[mov,mp4,m4a,3gp,3g2,mj2 @ 0x55d0c8a3e2c0] moov atom not found"
    fakeFfprobe(place, "clip.mp4", `echo "${said}" >&2; echo "{}"; exit 1`)
    const result = await read(place, { path })
    expect(result.failed).toEqual([
      { what: "container", reason: "program_failed", program: "ffprobe", detail: "ffprobe ended with exit 1." },
    ])
    expect(result.reported).toEqual(["[mov,mp4,m4a,3gp,3g2,mj2 @ 0x*] moov atom not found"])
    expect(result).toMatchObject({ kind: "mp4", size_bytes: 4729, declared_bytes: 4729, programs: RAN_FFPROBE })
    expect([headerIn(result), result.not_run]).toEqual([[], []])
  })

  test("gives a result its schema takes, whatever numbers the program printed", async () => {
    const path = put(place, "clip.mp4")
    const stream = { index: 0, codec_type: "video", codec_name: "h264", width: 0, height: -4, nb_frames: "0" }
    const printed = JSON.stringify({ streams: [stream], format: { duration: "9000000.000000" } })
    fakeFfprobe(place, "clip.mp4", `echo '${printed}'`)
    const result = await read(place, { path })
    // 37,832 bits over nine million seconds are under one bit a second.
    expect(result.container).toEqual({
      duration: { seconds: 9_000_000 },
      absent: {
        bit_rate: "The file's size over its duration is no whole number of bits a second that a result can give.",
      },
    })
    expect(result.streams).toMatchObject([{ index: 0, type: "video", codec: "h264" }])
    expect(Object.keys(result.streams?.[0]?.absent ?? {})).toEqual(expect.arrayContaining(["width", "height", "shown"]))
  })
})

describe("probe within the call's time", () => {
  const args = (path: string) => ({ method: "probe", path }) as const

  test("lists the header as not run where no time is left for it, and still gives what it read itself", async () => {
    const path = put(place, "clip.mp4")
    fakeFfprobe(place, "clip.mp4")
    const result = await probeFile(args(path), contextOf(place), 0)
    expect(result.not_run).toEqual([
      {
        what: "container",
        reason: "time_limit",
        program: "ffprobe",
        detail: "The call's time of 0 seconds passed before ffprobe had read the header.",
      },
    ])
    expect(result).toMatchObject({ kind: "mp4", size_bytes: 4729, declared_bytes: 4729, programs: [], failed: [] })
    expect(headerIn(result)).toEqual([])
    expect(runsOf(place.bin, "ffprobe")).toEqual([])
  })

  test("lists a picture's header as not run where no time is left for it", async () => {
    const path = put(place, "animated.gif")
    const result = await probeFile(args(path), contextOf(place), 0)
    expect(result.not_run).toEqual([
      {
        what: "picture",
        reason: "time_limit",
        detail: "The call's time of 0 seconds passed before the picture's header was read to its end.",
      },
    ])
    expect(result).toMatchObject({ kind: "gif", size_bytes: 1103, programs: [], failed: [] })
    expect(result.picture).toBeUndefined()
  })

  test("is cancelled as a whole when the call is, and gives no result", async () => {
    const call = new AbortController()
    const path = put(place, "clip.mp4")
    fakeFfprobe(place, "clip.mp4", "/bin/sleep 30")
    const reading = probeFile(args(path), { ...contextOf(place), signal: call.signal }).catch((error: unknown) => error)
    setTimeout(() => call.abort(), 300)
    expect(isAbortError(await reading)).toBe(true)
  })

  test("is cancelled, and not out of time, where both hold before a header is read", async () => {
    const gone = new AbortController()
    gone.abort()
    const ctx = { ...contextOf(place), signal: gone.signal }
    for (const name of ["animated.gif", "clip.mp4"]) {
      const refused = await probeFile(args(put(place, name)), ctx, 0).catch((error: unknown) => error)
      expect([name, isAbortError(refused)]).toEqual([name, true])
    }
  })
})
