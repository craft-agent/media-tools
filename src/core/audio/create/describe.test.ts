import { describe, expect, test } from "bun:test"
import { resolve } from "node:path"
import { translator } from "../../words"
import { CREATE_TRANSLATIONS, describeCreate } from "./describe"
import type { AudioCreateInput } from "./schemas"

/** A call with every kind of operation and every way of giving a range. */
const EVERY: AudioCreateInput["operations"] = [
  { op: "range", unit: "seconds", start: 1.5, end: 3 },
  { op: "range", unit: "seconds", start: 1.5 },
  { op: "range", unit: "seconds", end: 3 },
  { op: "pad", unit: "seconds", before: 0.5 },
  { op: "fade", direction: "in", unit: "samples", length: 4800, curve: "half_cosine" },
  { op: "gain", decibels: -6 },
  { op: "level", measure: "peak", target: -1 },
  { op: "reverse" },
  { op: "channels", matrix: "bs775_stereo" },
  { op: "rate", sample_rate: 44_100 },
  { op: "pitch", semitones: 12 },
  { op: "speed", factor: 1.5 },
  { op: "loop", unit: "seconds", length: 30 },
  { op: "append", path: "takes/b.wav", stream: 1 },
  { op: "append", path: "/takes/c.wav", unit: "seconds", gap: 0.25 },
]

/** Each way a file is asked to store a sample, with what a person is shown of its format and the Japanese of it. */
const ENCODINGS: [
  text: string,
  japanese: string,
  args: Pick<AudioCreateInput, "stored" | "bits">,
  values: Record<string, string | number>,
][] = [
  [
    "{format}, whole numbers of {bits} bits",
    "{format}、{bits} ビット整数",
    { stored: "whole", bits: 24 },
    { format: "wav", bits: 24 },
  ],
  ["{format}, 32-bit floating point", "{format}、32 ビット浮動小数点", { stored: "floating" }, { format: "wav" }],
]

/** The working directory of the calls. */
const CTX = { cwd: "/work" }

/** A call with every kind of operation, written as floating point. */
const CALL: AudioCreateInput = { path: "takes/a.flac", format: "wav", stored: "floating", operations: EVERY }

/** What a person is shown of a call in that directory. */
const shownOf = (args: AudioCreateInput) => describeCreate(args, CTX)

/** The value of the fact with a label. */
const factOf = (args: AudioCreateInput, label: string) =>
  shownOf(args).facts.find((fact) => fact.label === label)?.value

describe("what a person is shown of a call", () => {
  test("is a headline with the file's own name", () => {
    expect(shownOf(CALL).headline).toEqual({
      text: "About to write a sound from {source}",
      values: { source: "a.flac" },
    })
    expect(shownOf({ ...CALL, path: "takes/a.wav/../d.wav" }).headline?.values).toEqual({ source: "d.wav" })
  })

  test("is the source, the joined sounds, the operations, the format and the file, in that order", () => {
    expect(shownOf(CALL).facts.map(({ label }) => label)).toEqual(["Source", "Joined", "Operations", "Format", "Files"])
    expect(factOf(CALL, "Source")).toBe(resolve("/work", "takes/a.flac"))
    expect(factOf(CALL, "Files")).toEqual({ text: "{count} file: {name}", values: { count: 1, name: "audio.wav" } })
  })

  test("names the stream of the source where the call asks for one, 0 too", () => {
    for (const stream of [0, 2]) {
      expect(factOf({ ...CALL, stream }, "Source")).toBe(`${resolve("/work", "takes/a.flac")} (stream ${stream})`)
    }
  })

  test("names the file by the name the call gives", () => {
    expect(factOf({ ...CALL, name: "take_2" }, "Files")).toEqual({
      text: "{count} file: {name}",
      values: { count: 1, name: "take_2.wav" },
    })
  })

  test("is the count of the appended sounds, then each by its path and the stream the call asks of it", () => {
    expect(factOf(CALL, "Joined")).toEqual({
      text: "{count}: {list}",
      values: { count: 2, list: `${resolve("/work", "takes/b.wav")} (stream 1), ${resolve("/takes/c.wav")}` },
    })
    const operations: AudioCreateInput["operations"] = [{ op: "append", path: "b.wav", stream: 0 }]
    expect(factOf({ ...CALL, operations }, "Joined")).toEqual({
      text: "{count}: {list}",
      values: { count: 1, list: `${resolve("/work", "b.wav")} (stream 0)` },
    })
  })

  test("has no fact of joined sounds where the call appends none", () => {
    for (const operations of [undefined, [], [{ op: "reverse" as const }]]) {
      expect(shownOf({ ...CALL, operations }).facts.map(({ label }) => label)).toEqual([
        "Source",
        "Operations",
        "Format",
        "Files",
      ])
    }
  })

  test("is five facts however many sounds are appended, with the count of them first", () => {
    const operations = Array.from({ length: 16 }, (_, at) => ({ op: "append" as const, path: `${at}.wav` }))
    const { facts } = shownOf({ ...CALL, operations })
    expect(facts).toHaveLength(5)
    expect(facts[1]).toEqual({
      label: "Joined",
      value: {
        text: "{count}: {list}",
        values: { count: 16, list: operations.map(({ path }) => resolve("/work", path)).join(", ") },
      },
    })
  })

  test("is the count of the operations, then each kind by its name and what it takes", () => {
    expect(factOf(CALL, "Operations")).toEqual({
      text: "{count}: {list}",
      values: {
        count: 15,
        list: "range (1.5 to 3 seconds), range (from 1.5 seconds), range (to 3 seconds), pad (0.5 seconds before, 0 seconds after), fade (in, 4800 samples, half_cosine), gain (-6 dB), level (peak to -1 dBFS), reverse, channels (bs775_stereo), rate (to 44100 samples a second), pitch (12 semitones), speed (1.5 times), loop (to 30 seconds), append, append (0.25 seconds of silence)",
      },
    })
  })

  test.each<[line: string, operation: NonNullable<AudioCreateInput["operations"]>[number]]>([
    ["level (peak to -1 dBFS)", { op: "level", measure: "peak", target: -1 }],
    ["level (true_peak to -1 dBTP)", { op: "level", measure: "true_peak", target: -1 }],
    ["level (loudness to -16 LUFS)", { op: "level", measure: "loudness", target: -16 }],
    [
      "level (loudness to -16 LUFS, true peak at most -1 dBTP)",
      { op: "level", measure: "loudness", target: -16, max_true_peak: -1 },
    ],
    [
      "level (peak to -1 dBFS, true peak at most 0 dBTP)",
      { op: "level", measure: "peak", target: -1, max_true_peak: 0 },
    ],
  ])("says of a level: %s", (line, operation) => {
    expect(factOf({ ...CALL, operations: [operation] }, "Operations")).toEqual({
      text: "{count}: {list}",
      values: { count: 1, list: line },
    })
  })

  test.each<[line: string, operation: NonNullable<AudioCreateInput["operations"]>[number]]>([
    ["rate (to 44100 samples a second)", { op: "rate", sample_rate: 44_100 }],
    ["pitch (12 semitones)", { op: "pitch", semitones: 12 }],
    ["pitch (-3.5 semitones)", { op: "pitch", semitones: -3.5 }],
  ])("says of a resampling: %s", (line, operation) => {
    expect(factOf({ ...CALL, operations: [operation] }, "Operations")).toEqual({
      text: "{count}: {list}",
      values: { count: 1, list: line },
    })
  })

  test.each<[line: string, operation: NonNullable<AudioCreateInput["operations"]>[number]]>([
    ["speed (1.5 times)", { op: "speed", factor: 1.5 }],
    ["loop (to 30 seconds)", { op: "loop", unit: "seconds", length: 30 }],
    [
      "loop (to 30 seconds, crossfade 0.5 seconds, half_cosine)",
      { op: "loop", unit: "seconds", length: 30, crossfade: 0.5, curve: "half_cosine" },
    ],
    [
      "loop (to 1440000 samples, crossfade 480 samples, linear)",
      { op: "loop", unit: "samples", length: 1_440_000, crossfade: 480, curve: "linear" },
    ],
  ])("says of a change of time: %s", (line, operation) => {
    expect(factOf({ ...CALL, operations: [operation] }, "Operations")).toEqual({
      text: "{count}: {list}",
      values: { count: 1, list: line },
    })
  })

  test("is `none` where the call lists no operation", () => {
    for (const operations of [undefined, []]) {
      expect(factOf({ ...CALL, operations }, "Operations")).toEqual({ text: "none" })
    }
  })

  test("is the names of operations the gate would refuse, without failing", () => {
    const operations: AudioCreateInput["operations"] = [{ op: "reverse" }, { op: "append" }]
    expect(factOf({ ...CALL, operations }, "Operations")).toEqual({
      text: "{count}: {list}",
      values: { count: 2, list: "reverse, append" },
    })
    expect(factOf({ ...CALL, operations }, "Joined")).toBeUndefined()
  })

  test.each(ENCODINGS)("says of the format how a sample is stored: %s", (text, _, args, values) => {
    expect(factOf({ path: "a.wav", format: "wav", ...args }, "Format")).toEqual({ text, values })
  })

  test("is the format alone where the encoding cannot be executed", () => {
    expect(factOf({ path: "a.wav", format: "wav" }, "Format")).toBe("wav")
    expect(factOf({ path: "a.wav", format: "wav", stored: "whole" }, "Format")).toBe("wav")
    expect(factOf({ ...CALL, bits: 16 }, "Format")).toBe("wav")
  })
})

describe("the words of the audio write", () => {
  const ja = translator(CREATE_TRANSLATIONS, "ja")

  test("have their Japanese, each English text the tool writes", () => {
    const calls: AudioCreateInput[] = [CALL, { path: "a.wav", format: "wav", stored: "whole", bits: 16 }]
    const english = [
      "Write a new sound from sounds",
      "About to write a new sound from sounds",
      ...calls.flatMap((args) => {
        const { headline, facts } = shownOf(args)
        const words = facts.flatMap(({ label, value }) => [label, ...(typeof value === "string" ? [] : [value.text])])
        return [headline!.text, ...words]
      }),
    ]
    expect(english.filter((word) => CREATE_TRANSLATIONS.ja![word] === undefined)).toEqual([])
  })

  test.each(ENCODINGS)("have their Japanese for the format: %s", (text, japanese) => {
    expect(ja.template(text)).toBe(japanese)
  })

  test("keep the placeholders of each template", () => {
    for (const [english, japanese] of Object.entries(CREATE_TRANSLATIONS.ja!)) {
      expect(ja.template(english)).toBe(japanese)
    }
  })
})
