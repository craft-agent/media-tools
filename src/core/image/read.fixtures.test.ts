import { describe, expect, test } from "bun:test"
import { fixtureNames, kept, keptNames, keptOf } from "./expected.testing"

/**
 * What the read gives of every fixture by its kept call, held to what is kept in `fixtures/expected/`. The check
 * with the real programs holds the built command line to the same files.
 */

describe("the read of every fixture", () => {
  test("gives by its kept call what is kept for it", async () => {
    for (const name of fixtureNames()) {
      expect([name, await keptOf(name)]).toEqual([name, kept(name)])
    }
  })

  test("has a kept call for every fixture, and none for a file that is not there", () => {
    expect(keptNames()).toEqual(fixtureNames())
  })
})
