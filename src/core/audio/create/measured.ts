import type { JsonValue } from "../../errors"
import type { WrittenFile } from "../../output/writer"
import type { Metered } from "../meters"
import type { AudioKind, AudioStream } from "../schemas"
import type { Encoding } from "./encoding"
import type { AudioCreateOutput } from "./schemas"

/** What a result gives of the written file beside its name, its path, its size and its hash. */
export type FileFacts = Omit<AudioCreateOutput["files"][number], keyof WrittenFile>

/**
 * The facts of a written WAV: its kind, how it stores its samples as the package read them back, and what the
 * meters gave.
 */
export function factsOf(kind: AudioKind, stream: AudioStream, encoding: Encoding, metered: Metered): FileFacts {
  return { kind, stream, ...(encoding.stored === "whole" ? { dither: "none" as const } : {}), ...metered.parts }
}

/**
 * What the record holds of the written file: its facts without their lists and without any `absent`, which are
 * sentences.
 */
export function recordedFacts(facts: FileFacts): JsonValue {
  const { list: _list, ...fullScale } = facts.full_scale
  const kept = { ...facts, full_scale: fullScale }
  return JSON.parse(JSON.stringify(kept, (key, value: unknown) => (key === "absent" ? undefined : value)))
}
