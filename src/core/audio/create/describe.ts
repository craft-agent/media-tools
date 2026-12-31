import { basename, resolve } from "node:path"
import type { CallDescription, CallFact, CallValue, ToolContext } from "../../tool"
import type { Translations } from "../../words"
import type { LevelMeasure } from "../edit/level"
import { encodingOf, type Encoding } from "./encoding"
import { operationsOf, type Operation } from "./operations"
import { DEFAULT_NAME, EXTENSIONS, type AudioCreateInput } from "./schemas"

/** The unit the target of a level is in, by its measure. */
const LEVEL_UNITS: Readonly<Record<LevelMeasure, string>> = { peak: "dBFS", true_peak: "dBTP", loudness: "LUFS" }

/** The values of an operation as a person reads them, in the order of its keys, without its file. */
function valuesOf(operation: Operation): string[] {
  switch (operation.op) {
    case "range": {
      const { start, end, unit } = operation
      if (start === undefined) return [`to ${end} ${unit}`]
      return [end === undefined ? `from ${start} ${unit}` : `${start} to ${end} ${unit}`]
    }
    case "pad": {
      const { before, after, unit } = operation
      return [`${before} ${unit} before`, `${after} ${unit} after`]
    }
    case "fade":
      return [operation.direction, `${operation.length} ${operation.unit}`, operation.curve]
    case "gain":
      return [`${operation.decibels} dB`]
    case "level": {
      const { measure, target, max_true_peak } = operation
      const reached = `${measure} to ${target} ${LEVEL_UNITS[measure]}`
      return max_true_peak === undefined ? [reached] : [reached, `true peak at most ${max_true_peak} dBTP`]
    }
    case "reverse":
      return []
    case "channels":
      return [operation.matrix]
    case "rate":
      return [`to ${operation.sample_rate} samples a second`]
    case "pitch":
      return [`${operation.semitones} semitones`]
    case "speed":
      return [`${operation.factor} times`]
    case "loop": {
      const { length, crossfade, curve, unit } = operation
      const to = `to ${length} ${unit}`
      return curve === undefined ? [to] : [to, `crossfade ${crossfade} ${unit}`, curve]
    }
    case "append":
      return operation.unit === undefined ? [] : [`${operation.gap} ${operation.unit} of silence`]
  }
}

/** An operation as a person reads it: its name and, in brackets, its values. */
function lineOf(operation: Operation): string {
  const said = valuesOf(operation)
  return said.length === 0 ? operation.op : `${operation.op} (${said.join(", ")})`
}

/** The operations of a call: as executed, or by name alone where that cannot be told. */
function listOf(given: NonNullable<AudioCreateInput["operations"]>): string {
  try {
    return operationsOf(given).map(lineOf).join(", ")
  } catch {
    return given.map(({ op }) => op).join(", ")
  }
}

/** What a call does to the sound: how many operations, before they are listed, since a long value is cut. */
function operationsSaid(given: AudioCreateInput["operations"]): CallValue {
  if (given === undefined || given.length === 0) return { text: "none" }
  return { text: "{count}: {list}", values: { count: given.length, list: listOf(given) } }
}

/** How the file is written: its format, and how it stores a sample. */
function formatSaid(args: AudioCreateInput): string | CallValue {
  let encoding: Encoding
  try {
    encoding = encodingOf(args)
  } catch {
    return args.format
  }
  const { format } = encoding
  if (encoding.stored === "floating") return { text: "{format}, 32-bit floating point", values: { format } }
  return { text: "{format}, whole numbers of {bits} bits", values: { format, bits: encoding.bits } }
}

/** A sound of a call as a person reads it: its path, and the stream the call asks for of it, where it names one. */
function soundSaid(path: string, stream: number | undefined): string {
  return stream === undefined ? path : `${path} (stream ${stream})`
}

/**
 * The sounds a call appends, as one fact however many they are, since a prompt shows only so many facts; none where
 * it appends none. The count comes before the list, since a long value is cut.
 */
function joinedFacts(operations: NonNullable<AudioCreateInput["operations"]>, cwd: string): CallFact[] {
  const sounds = operations.flatMap(({ op, path, stream }) =>
    op !== "append" || path === undefined ? [] : [soundSaid(resolve(cwd, path), stream)],
  )
  if (sounds.length === 0) return []
  const value = { text: "{count}: {list}", values: { count: sounds.length, list: sounds.join(", ") } }
  return [{ label: "Joined", value }]
}

/** The file a call writes: the one there is, by its name. */
function filesSaid({ name = DEFAULT_NAME, format }: AudioCreateInput): CallValue {
  return { text: "{count} file: {name}", values: { count: 1, name: `${name}.${EXTENSIONS[format]}` } }
}

/** What a person approving a call of the audio write is shown. */
export function describeCreate(args: AudioCreateInput, ctx: Pick<ToolContext, "cwd">): CallDescription {
  const { operations = [] } = args
  const path = resolve(ctx.cwd, args.path)
  return {
    headline: { text: "About to write a sound from {source}", values: { source: basename(path) } },
    facts: [
      { label: "Source", value: soundSaid(path, args.stream) },
      ...joinedFacts(operations, ctx.cwd),
      { label: "Operations", value: operationsSaid(operations) },
      { label: "Format", value: formatSaid(args) },
      { label: "Files", value: filesSaid(args) },
    ],
  }
}

/** The translations of the title, the intent and the words of {@link describeCreate}. */
export const CREATE_TRANSLATIONS: Translations = {
  ja: {
    "Write a new sound from sounds": "音声から新しい音声を書き出す",
    "About to write a new sound from sounds": "音声から新しい音声を書き出そうとしています",
    "About to write a sound from {source}": "{source} から音声を書き出そうとしています",
    Source: "入力",
    Joined: "結合",
    Operations: "操作",
    "{count}: {list}": "{count} 件: {list}",
    Format: "形式",
    "{format}, whole numbers of {bits} bits": "{format}、{bits} ビット整数",
    "{format}, 32-bit floating point": "{format}、32 ビット浮動小数点",
    Files: "ファイル",
    "{count} file: {name}": "{count} 個: {name}",
    none: "なし",
  },
}
