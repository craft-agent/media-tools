import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { isToolError, type JsonValue } from "../errors"
import type { ListedProgram } from "../programs/needs"
import { contextOf, fakeBuild, makePlace, runsOf, type Place } from "../programs/programs.testing"
import { NEWEST, OLDEST, decodingPath, put, recordingPath, type RecordedBuild } from "./file.testing"
import { read } from "./read.testing"
import { FILE_METHODS, type FileMethod, type FileReadOutput } from "./schemas"

/**
 * What the file read gives of every fixture under every build that was measured: one expectation for each, kept
 * in `fixtures/expected/`. The tests hold each to what the two recorded builds give, and the check with the real
 * programs holds a real build to it.
 *
 * An expectation holds what the builds give alike, and no more: a value they give apart is held by no expectation,
 * and by the tests that read one build's recording. That the builds between the two recorded give the same is
 * what was measured, once, and nothing here shows it again.
 */

/** A result as an expectation holds it, or the error a call is refused with. */
export type Held = { [key: string]: JsonValue }

/**
 * The expectation of one fixture: of each method, what every measured build gives alike, and under `apart` where
 * in a result they give another value or none, as the keys from its root on, joined by dots.
 */
export type Expectation = Record<FileMethod, Held> & { apart?: Partial<Record<FileMethod, string[]>> }

/** The builds whose answers are kept, which every expectation is made from. */
const RECORDED: readonly RecordedBuild[] = [OLDEST, NEWEST]

/**
 * What a build between the two gives differently from both, which no recording here shows: it is what was
 * measured, and stays apart until a build is measured again. Of the seven that were, 5.1.9 takes the last sample
 * of the Opus stream of `clip.webm` and of the Vorbis stream of `subtitled.mkv` to come later, and 8.0.1 says a
 * line of that Opus stream.
 */
const BETWEEN: Readonly<Record<string, Partial<Record<FileMethod, readonly string[]>>>> = {
  "clip.webm": { decode: ["decoded.1.last_sample", "reported"] },
  "subtitled.mkv": { decode: ["decoded.1.last_sample"] },
}

/** The fixtures no build decodes, and what each recorded build's ffmpeg ended with on them. */
const NOT_DECODED: readonly string[] = ["animated.webp", "animated-alpha.webp", "animated-lossless.webp"]
const FAILED_EXIT: Readonly<Record<RecordedBuild, number>> = { [OLDEST]: 1, [NEWEST]: 69 }

const FIXTURES = new URL("./fixtures/", import.meta.url)
const EXPECTED = new URL("./fixtures/expected/", import.meta.url)

/** How the name of an expectation ends, after the name of its fixture. */
const ENDING = ".json"

/** The fixtures: every file of `fixtures/` but its README. */
export function fixtureNames(): string[] {
  return readdirSync(FIXTURES, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== "README.md")
    .map((entry) => entry.name)
    .sort()
}

/** The fixtures an expectation is kept for. */
export function expectedNames(): string[] {
  return readdirSync(EXPECTED)
    .filter((file) => file.endsWith(ENDING))
    .map((file) => file.slice(0, -ENDING.length))
    .sort()
}

/** The expectation that is kept for a fixture. */
export function expected(name: string): Expectation {
  return JSON.parse(readFileSync(new URL(`${name}${ENDING}`, EXPECTED), "utf8")) as Expectation
}

/**
 * A result as an expectation holds it: as JSON carries it, without the path and the note, which say where the
 * file is and what a result is, and with the programs by name alone, since every build has a version of its own.
 */
function heldOf(result: FileReadOutput): Held {
  const { path: _path, note: _note, ...rest } = JSON.parse(JSON.stringify(result)) as FileReadOutput
  return { ...rest, programs: rest.programs.map((program) => program.name) }
}

/** The line of shell that prints a file where it is there, on the standard output or on the error output. */
function print(path: string, toErrors = false): string {
  return existsSync(path) ? `/bin/cat "${path}"${toErrors ? " >&2" : ""}; ` : ""
}

/** How the arguments of a fake's run name the file it was run on. */
const ON_A_FILE = "/dev/fd/"

/** Throws where a fake was run on the file with no recording to print: what it then gave is no build's answer. */
function mustBeRecorded(place: Place, program: ListedProgram, recording: string): void {
  if (existsSync(recording) || !runsOf(place.bin, program).some((run) => run.includes(ON_A_FILE))) return
  throw new Error(`${program} was run on a file, and no recording of it is at ${recording}.`)
}

/**
 * What the read gives of a fixture under a recorded build, for each method. ffprobe prints and says what the build
 * printed and said, and ffmpeg does what the build did. Both are asked what they hold as the newest build answers:
 * its lists name every demuxer the fixtures need, and those kept of the oldest are cut to what other tests name.
 */
async function givenUnder(name: string, build: RecordedBuild): Promise<Record<FileMethod, Held>> {
  const place = makePlace()
  try {
    const path = put(place, name)
    const exit = NOT_DECODED.includes(name) ? FAILED_EXIT[build] : 0
    fakeBuild(
      place.bin,
      "ffprobe",
      NEWEST,
      `${print(recordingPath(name, build))}${print(recordingPath(name, build, "err"), true)}exit 0`,
    )
    fakeBuild(
      place.bin,
      "ffmpeg",
      NEWEST,
      `${print(decodingPath(name, build))}${print(decodingPath(name, build, "err"), true)}exit ${exit}`,
    )
    const given = {} as Record<FileMethod, Held>
    for (const method of FILE_METHODS) {
      given[method] = await read(place, { method, path }, contextOf(place)).then(heldOf, (error: unknown) => {
        if (!isToolError(error)) throw error
        return { error: { code: error.code, message: error.message } }
      })
    }
    mustBeRecorded(place, "ffprobe", recordingPath(name, build))
    mustBeRecorded(place, "ffmpeg", decodingPath(name, build))
    return given
  } finally {
    place.remove()
  }
}

function isRecord(value: JsonValue): value is { [key: string]: JsonValue } {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

/** What a value holds under a key of its own, or at a place of its list; nothing where it holds nothing there. */
function partAt(value: JsonValue, key: string | number): JsonValue | undefined {
  if (Array.isArray(value)) return Object.hasOwn(value, key) ? value[Number(key)] : undefined
  return isRecord(value) && Object.hasOwn(value, key) ? value[key] : undefined
}

/**
 * What every one of `values` gives alike, or nothing where they give nothing alike. The values are what each build
 * gives at `path` of a result, and where they give another value, or some give none, is added to `apart`: the
 * place of the value itself where nothing under it is alike, and else the places under it.
 */
function alike(
  values: readonly JsonValue[],
  path: readonly (string | number)[],
  apart: string[],
): JsonValue | undefined {
  if (values.every((value) => JSON.stringify(value) === JSON.stringify(values[0]))) return values[0]
  const placesBelow: string[] = []
  const alikeAt = (key: string | number): JsonValue | undefined => {
    const given = values.map((value) => partAt(value, key)).filter((part) => part !== undefined)
    if (given.length === values.length) return alike(given, [...path, key], placesBelow)
    placesBelow.push([...path, key].join("."))
    return undefined
  }
  let held: JsonValue | undefined
  if (values.every(isRecord)) {
    const keys = [...new Set(values.flatMap((value) => Object.keys(value)))]
    const alikeKeyed = keys.flatMap((key) => {
      const part = alikeAt(key)
      return part === undefined ? [] : [[key, part] as const]
    })
    // A result always holds something alike, so its root is never set apart as a whole.
    if (alikeKeyed.length > 0 || path.length === 0) held = Object.fromEntries(alikeKeyed)
  } else if (values.every((value): value is JsonValue[] => Array.isArray(value))) {
    const first = values[0]!
    const entries = values.every((list) => list.length === first.length) ? first.map((_, at) => alikeAt(at)) : undefined
    // A list is alike entry by entry, or not at all: a list with an entry left out would be another list.
    if (entries !== undefined && entries.every((entry): entry is JsonValue => entry !== undefined)) held = entries
  }
  apart.push(...(held === undefined ? [path.join(".")] : placesBelow))
  return held
}

/** A result without the value at a place, which it must hold. */
function without(result: Held, place: string): Held {
  const copy = JSON.parse(JSON.stringify(result)) as Held
  const keys = place.split(".")
  const last = keys.pop()!
  const holder = keys.reduce<JsonValue | undefined>((at, key) => (at === undefined ? at : partAt(at, key)), copy)
  if (holder === undefined || !isRecord(holder) || !(last in holder)) throw new Error(`No result holds ${place}.`)
  delete holder[last]
  return copy
}

/** The expectation of a fixture, made from what the recorded builds give of it and from what is known of the others. */
export async function expectationOf(name: string): Promise<Expectation> {
  const given = await Promise.all(RECORDED.map((build) => givenUnder(name, build)))
  const held = {} as Record<FileMethod, Held>
  const apart: Partial<Record<FileMethod, string[]>> = {}
  for (const method of FILE_METHODS) {
    const placesApart: string[] = []
    let heldAlike = alike(
      given.map((givenUnderBuild) => givenUnderBuild[method]),
      [],
      placesApart,
    ) as Held
    for (const place of BETWEEN[name]?.[method] ?? []) {
      heldAlike = without(heldAlike, place)
      placesApart.push(place)
    }
    held[method] = heldAlike
    if (placesApart.length > 0) apart[method] = placesApart.sort()
  }
  return Object.keys(apart).length === 0 ? held : { ...held, apart }
}

/** How many fixtures are read at once: each read starts some ten programs, which a machine runs side by side. */
const AT_ONCE = 8

/** The expectation of each of these fixtures, a few at a time. */
export async function expectationsOf(names: readonly string[]): Promise<Expectation[]> {
  const expectations: Expectation[] = []
  for (let from = 0; from < names.length; from += AT_ONCE) {
    expectations.push(...(await Promise.all(names.slice(from, from + AT_ONCE).map(expectationOf))))
  }
  return expectations
}

/**
 * Writes the expectation of every fixture, each as one line of JSON, which the formatter then lays out. The README
 * of the fixtures says when: after a fixture, a recording or what a result holds has changed.
 */
export async function writeExpectations(): Promise<void> {
  const names = fixtureNames()
  const expectations = await expectationsOf(names)
  names.forEach((name, at) => {
    writeFileSync(fileURLToPath(new URL(`${name}${ENDING}`, EXPECTED)), `${JSON.stringify(expectations[at])}\n`)
  })
}
