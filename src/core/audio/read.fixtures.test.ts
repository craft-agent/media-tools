import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { readFileSync, readdirSync } from "node:fs"
import { makePlace, type Place } from "../programs/programs.testing"
import { putFixture, read } from "./read.testing"

/** A call of a fixture, and what it must give. */
type Kept = { arguments: Record<string, unknown> & { path: string }; result: Record<string, unknown> }

/** Where the WAV fixtures are. */
const FIXTURES = new URL("./fixtures/", import.meta.url)

/** Where what the read must give of them is kept. */
const EXPECTED = new URL("./expected/", FIXTURES)

/** Each kept call, by the name of its file. */
const KEPT = readdirSync(EXPECTED)
  .filter((file) => file.endsWith(".json"))
  .sort()
  .map((file) => [file, JSON.parse(readFileSync(new URL(file, EXPECTED), "utf8")) as Kept] as const)

let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => place.remove())

describe("the read of a fixture", () => {
  test.each(KEPT)("gives what is kept in %s", async (_, kept) => {
    putFixture(place, kept.arguments.path)
    const { path, note, ...result } = await read(place, kept.arguments)
    expect(result).toEqual(kept.result as typeof result)
    expect(result.programs).toEqual([])
  })

  test("has a kept result for every fixture", () => {
    const fixtures = readdirSync(FIXTURES).filter((file) => file.endsWith(".wav"))
    const measured = new Set(KEPT.map(([, kept]) => kept.arguments.path))
    expect(fixtures.length).toBeGreaterThan(0)
    expect(fixtures.filter((fixture) => !measured.has(fixture))).toEqual([])
  })
})
