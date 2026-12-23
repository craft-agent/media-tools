import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { appendFileSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { RecordNotDone } from "../record/form"
import { MISUSE, bytes, failure, namesIn, pause } from "./output.testing"
import { startRecording, type Statement } from "./record"
import { TOOL, makeRecordingPlace, statement, type RecordingPlace } from "./record.testing"

let place: RecordingPlace

beforeEach(() => {
  place = makeRecordingPlace()
})

afterEach(() => place.end())

describe("a record that is not written", () => {
  /** What a call that states `stated` fails its record with; its file stays, and no record is beside it. */
  const refused = async (stated: Partial<Statement>): Promise<unknown> => {
    const recording = place.start()
    await recording.write("a.png", bytes("one"))
    const error = await failure(recording.finish(statement(stated)))
    expect(namesIn(recording.folder!)).toEqual(["a.png"])
    await recording.close()
    return error
  }

  test("is one in which a tool states a path of its own, which the form has no place for", async () => {
    const path = join(place.work, "clip.mp4")
    const said = `ffmpeg: ${path}: Invalid data found`
    expect(await refused({ measures: { from: path } })).toMatchObject({
      ...MISUSE,
      message: "A tool stated a record that is not in the record's form.",
      details: { problems: [{ at: "measures.from", problem: "A text a tool states holds no / and no \\." }] },
    })
    expect(await refused({ measures: { "a.png": { method: said } } })).toMatchObject(MISUSE)
    expect(await refused({ measures: { "deep/clip.mp4": 1 } })).toMatchObject(MISUSE)
    expect(await refused({ programs: [{ name: "ffmpeg", version: "8.1.2 built at home" }] })).toMatchObject(MISUSE)
    expect(await refused({ programs: [{ name: "ffmpeg", version: "/opt/bin/ffmpeg" }] })).toMatchObject(MISUSE)
    // An entry of a result, with its sentence for a person, is no entry of a record.
    const entry = { what: "sheet", reason: "program_missing", detail: said } as RecordNotDone
    expect(await refused({ failed: [entry] })).toMatchObject(MISUSE)
    expect(await refused({ not_run: [entry] })).toMatchObject({ details: { problems: [{ at: "not_run.0" }] } })
  })

  test("is one that states what JSON cannot hold, which is refused and never written as something else", async () => {
    // Written out, a number that is none would stand as null: a measure nobody took.
    for (const none of [Number.NaN, Number.POSITIVE_INFINITY, undefined]) {
      const measures = { "a.png": { peak: none } } as Statement["measures"]
      expect([none, await refused({ measures })]).toEqual([
        none,
        expect.objectContaining({ ...MISUSE, message: "A tool stated a record that is not in the record's form." }),
      ])
    }
  })

  test("is one that would be another once it is written, where a value writes itself as something else", async () => {
    // Written out, the measure would stand as a text the tool never stated.
    const hooked = Object.defineProperty({ width: 64 }, "toJSON", { value: () => "sixty-four" })
    expect(await refused({ measures: { "a.png": hooked } })).toMatchObject({
      ...MISUSE,
      message: expect.stringContaining("another one once it is written"),
    })
    // A zero that is written as 0 is the same number, and an entry that leaves out what it has none of is whole.
    const recording = place.start()
    await recording.write("a.png", bytes("one"))
    const stated = statement({ measures: { gain: -0 }, not_run: [{ what: "sheet", reason: "time_limit" }] })
    const { record } = await recording.finish(stated)
    expect(JSON.parse(readFileSync(record, "utf8"))).toMatchObject({ measures: { gain: 0 } })
  })

  test("is one of a call that wrote no file, and a second one of a call", async () => {
    const none = place.start()
    expect(await failure(none.finish(statement()))).toMatchObject(MISUSE)
    const twice = place.start()
    await twice.write("a.png", bytes("one"))
    await twice.finish(statement())
    expect(await failure(twice.finish(statement()))).toMatchObject(MISUSE)
    expect(await failure(twice.write("b.png", bytes("late")))).toMatchObject(MISUSE)
    expect(namesIn(place.folder())).toEqual(["a.png", "record.json"])
  })

  test("is one of a call a source of which changed: the call fails as stale, and its files stay", async () => {
    const recording = place.start()
    await recording.source(await place.source("clip.mp4", "the clip"))
    await recording.write("a.png", bytes("one"))
    appendFileSync(join(place.work, "clip.mp4"), " and more")
    expect(await failure(recording.finish(statement()))).toMatchObject({ code: "stale" })
    expect(namesIn(place.folder())).toEqual(["a.png"])
    // The record was asked for, and is not asked for again.
    expect(await failure(recording.finish(statement()))).toMatchObject(MISUSE)
  })

  test("is one of a call that ended, or failed: its files stay, and no record says they are whole", async () => {
    const recording = place.start()
    await recording.write("a.png", bytes("one"))
    const clip = await place.source("clip.mp4", "the clip")
    // From the moment the end is asked for, and not only once it has come.
    const ended = recording.close()
    const late = [recording.finish(statement()), recording.write("b.png", bytes("late")), recording.source(clip)]
    for (const each of late) expect(await failure(each)).toMatchObject(MISUSE)
    await ended
    expect(await failure(recording.finish(statement()))).toMatchObject(MISUSE)
    expect(recording.recorded).toBe(false)
    expect(namesIn(place.folder())).toEqual(["a.png"])
    // The end is one, however often it is asked for.
    expect(recording.close()).toBe(ended)
  })

  test("is refused without a word to whoever does not wait for the refusal", async () => {
    // A refusal nobody waits for is answered where it is made: one that was not would fail the tests after this.
    const recording = place.start()
    void recording.finish(statement())
    void recording.finish(statement())
    await recording.close()
    void recording.finish(statement())
    void recording.write("late.png", bytes("refused"))
    await pause(10)
    expect(recording.recorded).toBe(false)
  })

  test("is one larger than a record may be", async () => {
    expect(await refused({ measures: { long: "x".repeat(1_100_000) } })).toMatchObject({
      ...MISUSE,
      message: "A record takes at most 1048576 bytes.",
    })
  })

  test("is one of a call with no version of the package from its entry point, or a tool with no tool's ID", () => {
    const runtime = { cli: "tools-cli", env: { HOME: place.home } }
    expect(() => startRecording(TOOL, place.ctx({ runtime }))).toThrow("A record names the package's version")
    expect(() => startRecording("still", place.ctx())).toThrow("A tool that writes has an ID")
  })
})
