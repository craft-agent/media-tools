import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { runsOf } from "../../programs/programs.testing"
import { fakeFfmpeg, fakeProbe, putFlac, putWav, soundSection, writes } from "../read.testing"
import { FIRST, SECOND, create, folders, makeCreatePlace, refusal, samplesAt, type CreatePlace } from "./create.testing"
import { SOURCES_REPORTED, noteOf } from "./schemas"

/** The place a test runs in. */
let place: CreatePlace

beforeEach(() => {
  place = makeCreatePlace()
})

afterEach(() => place.remove())

/** Puts a sound of these samples as a WAV of floating point, and gives its path. */
const put = (name: string, samples: number[], rate = 8000) => putWav(place, samples, { rate, floating: true }, name)

/** Puts fakes into a place for a sound ffmpeg decodes, saying `said` on its error output. */
function fakes(said = "", samples: number[] = SECOND): void {
  fakeProbe(place, [soundSection(0)])
  fakeFfmpeg(place, `${said}${writes(place, samples, { rate: 8000, channels: 1 })}`)
}

/** The runs of ffmpeg on a file. */
const decodings = () => runsOf(place.bin, "ffmpeg").filter((run) => run.includes("/dev/fd/"))

describe("a sound that is appended", () => {
  test("is given after the call's own, with the operation that joined it, after a gap", async () => {
    const path = put("first.wav", FIRST)
    const next = put("second.wav", SECOND)
    const operations = [{ op: "append", path: "second.wav", gap: 0.00025, unit: "seconds" }]
    const result = await create(place, { path, operations })
    expect(result.sources.map(({ path: real, samples }) => [real, samples])).toEqual([
      [path, 4],
      [next, 2],
    ])
    expect(result.operations).toEqual([
      { op: "append", source: 1, unit: "seconds", gap: 0.00025, gap_samples: 2, samples: 8, seconds: 0.001 },
    ])
    expect(await samplesAt(result.files[0]!.path)).toEqual([...FIRST, 0, 0, ...SECOND])
  })

  test("says how long each source lasts, to the microsecond", async () => {
    const result = await create(place, { path: put("first.wav", [0.5, -0.5, 0.25], 44_100) })
    expect(result.sources[0]!.seconds).toBe(0.000068)
  })

  test("is numbered by its place among the sounds, the same file given twice too", async () => {
    const path = put("first.wav", FIRST)
    const operations = [{ op: "append", path }, { op: "reverse" }, { op: "append", path }]
    const result = await create(place, { path, operations })
    expect(result.sources.map((one) => one.path)).toEqual([path, path, path])
    expect(result.operations.map(({ source }) => source)).toEqual([1, undefined, 2])
    const doubled = [...FIRST, ...FIRST]
    expect(await samplesAt(result.files[0]!.path)).toEqual([...[...doubled].reverse(), ...FIRST])
  })

  test("of another rate is refused with the operation's place and name, and nothing is written", async () => {
    const path = put("first.wav", FIRST)
    put("fast.wav", SECOND, 16_000)
    const error = await refusal(place, { path, operations: [{ op: "reverse" }, { op: "append", path: "fast.wav" }] })
    expect(error).toMatchObject({ code: "invalid_argument", details: { operation: 2 } })
    expect((error as Error).message).toBe(
      "Operation 2 (append): The sound to append has 16,000 samples a second in 1 channel, and the one it follows 8,000 in 1: nothing is resampled or mixed down that a call did not ask for.",
    )
    expect(folders(place)).toEqual([])
  })

  test("is read when its turn comes, and not where an operation before it is refused", async () => {
    fakes()
    const path = put("first.wav", FIRST)
    const fade = { op: "fade", direction: "in", unit: "samples", length: 9, curve: "linear" }
    const error = await refusal(place, { path, operations: [fade, { op: "append", path: putFlac(place) }] })
    expect((error as Error).message).toStartWith("Operation 1 (fade): ")
    expect(decodings()).toEqual([])
    expect(folders(place)).toEqual([])
  })
})

describe("a source ffmpeg decodes", () => {
  test("is said to be, with the programs, what was said of it and the note of a decoded source", async () => {
    fakes('echo "a warning" >&2; ', FIRST)
    const result = await create(place, { path: putFlac(place) })
    expect(result.sources[0]).toMatchObject({
      kind: "flac",
      stream: { decoded_by: "ffmpeg" },
      samples: 4,
      reported: ["a warning"],
    })
    expect(result.programs).toEqual([
      { name: "ffprobe", version: "9.1" },
      { name: "ffmpeg", version: "9.1" },
    ])
    expect(result.note).toBe(noteOf("floating", true, false))
    expect(await samplesAt(result.files[0]!.path)).toEqual(FIRST)
  })

  test("that is only appended makes the note of a decoded source too", async () => {
    fakes()
    const operations = [{ op: "append", path: putFlac(place) }]
    const result = await create(place, { path: put("first.wav", FIRST), operations })
    expect(result.sources.map(({ stream }) => stream.decoded_by)).toEqual(["package", "ffmpeg"])
    expect(result.note).toBe(noteOf("floating", true, false))
    expect(await samplesAt(result.files[0]!.path)).toEqual([...FIRST, ...SECOND])
  })

  test("has what was said of it cut, and counted over every source", async () => {
    fakes('i=0; while [ $i -lt 60 ]; do i=$((i+1)); echo "line $i" >&2; done; ')
    const path = putFlac(place)
    const result = await create(place, { path, operations: [{ op: "append", path }] })
    expect(result.sources.map(({ reported }) => reported.length)).toEqual([50, 50])
    expect(result.cut).toEqual({ [SOURCES_REPORTED]: 20 })
  })
})
