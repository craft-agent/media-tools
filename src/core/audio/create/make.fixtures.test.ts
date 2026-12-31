import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { Buffer } from "node:buffer"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { putBytes } from "../../file/file.testing"
import { create, makeCreatePlace, type CreatePlace } from "./create.testing"

/** A source of `fixtures/sources/`, as `fixtures/cases.json` describes it. */
type KeptSource = { rate: number; channels: number; frames: number }

/** A call of `fixtures/cases.json`, and what it must give. */
type KeptCase = {
  name: string
  /** The arguments of the call, each file by its name in `fixtures/sources/`. */
  args: { path: string; operations?: Record<string, unknown>[] } & Record<string, unknown>
  /** The samples the sound holds in each channel after each operation. */
  lengths: number[]
  /** What the written file holds: its rate, its channels, its samples in each channel and its bytes. */
  rate: number
  channels: number
  frames: number
  bytes: number
  /** What each `level` among the operations must say of itself, by its place from 0. */
  levels?: Record<string, Record<string, unknown>>
  /** The SHA-256 of the file the call must write, where the file itself is not kept. */
  sha256?: string
  /** For a call with a `level`: what a read gives of the written file, the loudness where the sound has one. */
  measured?: { peak: number; true_peak: number; loudness?: number }
  /** What each `loop` among the operations must give as its seams, by its place from 0. */
  seams?: Record<string, Record<string, unknown>>
}

/** Where the kept sources, calls and files are. */
const FIXTURES = new URL("./fixtures/", import.meta.url)

/** The sources and the calls, as the script wrote them. */
const kept: { sources: Record<string, KeptSource>; cases: KeptCase[] } = JSON.parse(
  readFileSync(new URL("cases.json", FIXTURES), "utf8"),
)

/** The bytes of a kept file. */
function keptBytes(path: string): Buffer {
  return readFileSync(new URL(path, FIXTURES))
}

/** Every call by its name. */
const CASES = kept.cases.map((each) => [each.name, each] as const)

/** The calls that bring the sound to a level. */
const LEVELED = CASES.filter(([, each]) => each.levels !== undefined)

/** The calls that loop the sound. */
const LOOPED = CASES.filter(([, each]) => each.seams !== undefined)

/** What a level can say of itself beside what the call gave. */
const SAID = [
  "measure_before",
  "decibels",
  "measure_after",
  "reached",
  "limited_by",
  "true_peak_before",
  "true_peak_after",
] as const

/** The place a test runs in, with every kept source in its working directory and no program on its `PATH`. */
let place: CreatePlace

beforeEach(() => {
  place = makeCreatePlace()
  for (const name of Object.keys(kept.sources)) {
    putBytes(place, `${name}.wav`, new Uint8Array(keptBytes(`sources/${name}.wav`)))
  }
})

afterEach(() => place.remove())

describe("the audio write, against a second reading of the conventions", () => {
  test("is held to 30 calls on 5 sources, 6 of them with a level and 3 with a loop", () => {
    expect([CASES.length, Object.keys(kept.sources).length, LEVELED.length, LOOPED.length]).toEqual([30, 5, 6, 3])
  })

  test.each(Object.entries(kept.sources))(
    "reads the kept source %s as the script laid it out",
    async (name, source) => {
      const result = await create(place, { path: `${name}.wav` })
      const { stream, samples } = result.sources[0]!
      expect([stream.sample_rate, stream.channels, samples]).toEqual([source.rate, source.channels, source.frames])
    },
  )

  test.each(CASES)("writes the file the script worked out, byte for byte: %s", async (_, each) => {
    const result = await create(place, each.args)
    const file = result.files[0]!
    expect(result.operations.map(({ samples }) => samples)).toEqual(each.lengths)
    expect([file.stream.sample_rate, file.stream.channels, file.samples.decoded, file.size_bytes]).toEqual([
      each.rate,
      each.channels,
      each.frames,
      each.bytes,
    ])
    const written = readFileSync(file.path)
    if (each.sha256 === undefined) expect(written.equals(keptBytes(`expected/${each.name}.wav`))).toBe(true)
    else expect(createHash("sha256").update(written).digest("hex")).toBe(each.sha256)
    expect(result.programs).toEqual([])
  })

  test.each(LEVELED)(
    "says of a level what the script worked out, and measures the file as it did: %s",
    async (_, each) => {
      const result = await create(place, each.args)
      for (const [at, said] of Object.entries(each.levels!)) {
        const ran: Record<string, unknown> = result.operations[Number(at)]!
        expect(Object.fromEntries(SAID.filter((key) => key in ran).map((key) => [key, ran[key]]))).toEqual(said)
      }
      const file = result.files[0]!
      const measured = { peak: file.peak?.level, true_peak: file.true_peak?.level, loudness: file.loudness?.integrated }
      expect(measured).toEqual({ loudness: undefined, ...each.measured! })
    },
  )

  test.each(LOOPED)("gives the seams of a loop as the script worked them out: %s", async (_, each) => {
    const result = await create(place, each.args)
    for (const [at, seams] of Object.entries(each.seams!)) {
      expect(result.operations[Number(at)]!.seams).toStrictEqual(seams as never)
    }
  })

  test("is held to two files of one length for the same operations in two orders", () => {
    const [one, other] = ["one-way", "other-way"].map((name) => {
      const { args } = kept.cases.find((each) => each.name === name)!
      const operations = args.operations!.map((operation) => JSON.stringify(operation))
      return { operations, bytes: keptBytes(`expected/${name}.wav`) }
    })
    expect(other!.operations).not.toEqual(one!.operations)
    expect([...other!.operations].sort()).toEqual([...one!.operations].sort())
    expect(other!.bytes).toHaveLength(one!.bytes.length)
    expect(other!.bytes.equals(one!.bytes)).toBe(false)
  })
})
