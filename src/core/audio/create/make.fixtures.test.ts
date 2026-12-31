import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { Buffer } from "node:buffer"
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
  test("is held to 14 calls on 4 sources", () => {
    expect([CASES.length, Object.keys(kept.sources).length]).toEqual([14, 4])
  })

  test.each(Object.entries(kept.sources))(
    "reads the kept source %s as the script laid it out",
    async (name, source) => {
      const result = await create(place, { path: `${name}.wav` })
      const { stream, samples } = result.sources[0]!
      expect([stream.sample_rate, stream.channels, samples]).toEqual([source.rate, source.channels, source.frames])
    },
  )

  test.each(CASES)("writes the kept file, byte for byte: %s", async (_, each) => {
    const result = await create(place, each.args)
    const file = result.files[0]!
    expect(result.operations.map(({ samples }) => samples)).toEqual(each.lengths)
    expect([file.stream.sample_rate, file.stream.channels, file.samples.decoded, file.size_bytes]).toEqual([
      each.rate,
      each.channels,
      each.frames,
      each.bytes,
    ])
    expect(readFileSync(file.path).equals(keptBytes(`expected/${each.name}.wav`))).toBe(true)
    expect(result.programs).toEqual([])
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
