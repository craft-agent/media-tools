import { describe, expect, test } from "bun:test"
import { z } from "zod"
import { NO_SAMPLES_NOTE, PACKAGE_NOTE, audioReadInput, audioReadOutput } from "./schemas"

/** A result that holds no more than every result does. */
const BARE = {
  report_version: 1,
  method: "measure",
  path: "/work/sound.flac",
  kind: "flac",
  size_bytes: 42,
  reported: [],
  programs: [],
  failed: [],
  not_run: [],
  note: NO_SAMPLES_NOTE,
}

/** Whether the schema of a result takes `more` beside what every result holds. */
const takes = (more: Record<string, unknown>) => audioReadOutput.safeParse({ ...BARE, ...more }).success

describe("the arguments of the audio read", () => {
  test("name the lists the limit caps", () => {
    const { properties } = z.toJSONSchema(audioReadInput, { io: "input" })
    expect(properties?.limit).toMatchObject({
      description:
        "The most entries each of `reported`, `full_scale.list` and `silence.inside.list` holds, 1 to 200; 50 by default. What is left out is counted under `cut`.",
    })
  })
})

describe("the form of a result", () => {
  test("holds what every result does, and each part the samples add", () => {
    expect(takes({})).toBe(true)
    expect(takes({ note: PACKAGE_NOTE, rms: { absent: { level: "x" } }, cut: { "full_scale.list": 1 } })).toBe(true)
    expect(takes({ thresholds: [{ name: "max_true_peak", given: -1, absent: { measured: "x" } }] })).toBe(true)
  })

  test("takes no key it does not name, at the top or inside a part", () => {
    expect(takes({ title: "A title a person wrote" })).toBe(false)
    expect(takes({ peak: { magnitude: 1, title: "x" } })).toBe(false)
    expect(takes({ cut: { failed: 1 } })).toBe(false)
  })

  test("names only the kinds, the parts and the reasons there are", () => {
    expect(takes({ kind: "png" })).toBe(false)
    expect(takes({ not_run: [{ what: "loudness", reason: "low_rate", detail: "x" }] })).toBe(true)
    expect(takes({ not_run: [{ what: "peak", reason: "low_rate", detail: "x" }] })).toBe(false)
    expect(takes({ not_run: [{ what: "samples", reason: "no_luck", detail: "x" }] })).toBe(false)
    expect(takes({ failed: [{ what: "samples", reason: "time_limit", detail: "x" }] })).toBe(false)
  })

  test("takes no number that stands for none", () => {
    for (const stream of [{ sample_rate: 0 }, { channels: 0 }]) {
      const whole = { index: 0, sample_rate: 1, channels: 1, decoded_by: "package" }
      expect(takes({ stream: whole })).toBe(true)
      expect([stream, takes({ stream: { ...whole, ...stream } })]).toEqual([stream, false])
    }
    expect(takes({ cut: { reported: 0 } })).toBe(false)
  })

  test("is written as a JSON schema that closes every object", () => {
    const schema = z.toJSONSchema(audioReadOutput)
    expect(schema.additionalProperties).toBe(false)
    expect(schema.properties?.stream).toMatchObject({ additionalProperties: false })
    expect(schema.properties?.channels).toMatchObject({ items: { additionalProperties: false } })
    expect(schema.properties?.full_scale).toMatchObject({ additionalProperties: false })
  })
})
