import { readFileSync, readdirSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import type { JsonValue } from "../errors"
import { makePlace } from "../programs/programs.testing"
import { STRIPES, putKept, read } from "./read.testing"

/**
 * What the image read gives of each of this module's own fixtures by one call is kept in `fixtures/expected/`,
 * with the call's arguments. No program reads a PNG, so what is kept is every machine's: the tests hold the tool
 * to each, and the check with the real programs holds the built command line to the same files, under each
 * runtime and on each system it runs on.
 */

/** An object as JSON carries it. */
type JsonRecord = { [key: string]: JsonValue }

/**
 * A kept call: its arguments but for its method and its file's path, and what the read gives of the fixture by
 * them.
 */
type Kept = { arguments: JsonRecord; result: JsonRecord }

/** The call each fixture is kept by. Between them the calls ask for every measure and give every threshold. */
const CALLS: Readonly<Record<string, JsonRecord>> = {
  "cutout.png": {
    alpha_at_least: 255,
    backdrops: ["#ffffff", "#000000"],
    min_margin: 3,
    max_offset: 1,
    min_contrast: 4.5,
    max_size_bytes: 1024,
  },
  "residue.png": {
    key_colors: [
      { hex: "#00ff00", max_pixels: 0 },
      { hex: "#00ff00", tolerance: 4, max_pixels: 4 },
    ],
  },
  "palette.png": { palette: { colors: [...STRIPES], max_off: 0 }, limit: 3 },
}

/** The folder of this module's own fixtures. */
const FIXTURES = new URL("./fixtures/", import.meta.url)

/** The folder of the kept calls. */
const EXPECTED = new URL("./fixtures/expected/", import.meta.url)

/** How the name of a kept call's file ends, after the name of its fixture. */
const ENDING = ".json"

/** The fixtures: every file of `fixtures/` but its README. */
export function fixtureNames(): string[] {
  return readdirSync(FIXTURES, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== "README.md")
    .map((entry) => entry.name)
    .sort()
}

/** The fixtures a call is kept for. */
export function keptNames(): string[] {
  return readdirSync(EXPECTED)
    .filter((file) => file.endsWith(ENDING))
    .map((file) => file.slice(0, -ENDING.length))
    .sort()
}

/** The call that is kept for a fixture. */
export function kept(name: string): Kept {
  return JSON.parse(readFileSync(new URL(`${name}${ENDING}`, EXPECTED), "utf8")) as Kept
}

/**
 * A fixture measured through the tool by its call. The result is held as JSON carries it, without the path and the
 * note, which say where the file is and what a result is.
 */
export async function keptOf(name: string): Promise<Kept> {
  const args = CALLS[name]
  if (args === undefined) throw new Error(`No call is kept for ${name}.`)
  const place = makePlace()
  try {
    const result = await read(place, { path: putKept(place, name), ...args })
    const { path: _path, note: _note, ...held } = JSON.parse(JSON.stringify(result)) as Kept["result"]
    return { arguments: args, result: held }
  } finally {
    place.remove()
  }
}

/**
 * Writes the kept call of every fixture, each as one line of JSON, which the formatter then lays out. The README
 * of the fixtures says when: after a fixture or what a result holds has changed.
 */
export async function writeKept(): Promise<void> {
  for (const name of fixtureNames()) {
    const line = `${JSON.stringify(await keptOf(name))}\n`
    writeFileSync(fileURLToPath(new URL(`${name}${ENDING}`, EXPECTED)), line)
  }
}
