import { describe, expect, test } from "bun:test"
import { expected, expectedNames, expectationsOf, fixtureNames } from "./expected.testing"

/**
 * What the read gives of every fixture, held to the expectation kept for it in `fixtures/expected/`: what the
 * oldest and the newest of the measured builds printed for the file is put through the tool, and what both give
 * alike is the expectation. No program runs here; the check with the real programs holds a real build to the same
 * files.
 */

/** In how many parts the fixtures are read, so that each part is read within a test's time on a slow machine. */
const PARTS = 4
const names = fixtureNames()

describe("the read of every fixture", () => {
  for (let part = 0; part < PARTS; part++) {
    test(`gives what its expectation holds, under both recorded builds (part ${part + 1} of ${PARTS})`, async () => {
      const partNames = names.filter((_, at) => at % PARTS === part)
      const given = await expectationsOf(partNames)
      partNames.forEach((name, at) => expect([name, given[at]]).toEqual([name, expected(name)]))
    })
  }

  test("has an expectation for every fixture, and none for a file that is not there", () => {
    expect(expectedNames()).toEqual(names)
  })
})
