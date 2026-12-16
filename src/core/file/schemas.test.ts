import { describe, expect, test } from "bun:test"
import { z } from "zod"
import { CONTAINER_NOTE, CUT_LISTS, DECODE_NOTE, PICTURE_NOTE, fileReadInput, fileReadOutput } from "./schemas"

/** A result that holds no more than every result does. */
const BARE = {
  report_version: 1,
  method: "probe",
  path: "/work/clip.mp4",
  kind: "mp4",
  size_bytes: 4729,
  reported: [],
  programs: [],
  failed: [],
  not_run: [],
  note: CONTAINER_NOTE,
}

/** Whether the schema of a result takes `more` beside what every result holds. */
const takes = (more: Record<string, unknown>) => fileReadOutput.safeParse({ ...BARE, ...more }).success

describe("the arguments of the file read", () => {
  test("are a method, a path and a limit, and nothing else", () => {
    expect(fileReadInput.safeParse({ method: "probe", path: "clip.mp4" }).success).toBe(true)
    expect(fileReadInput.safeParse({ method: "probe", path: "clip.mp4", limit: 200 }).success).toBe(true)
    expect(fileReadInput.safeParse({ method: "decode", path: "clip.mp4" }).success).toBe(true)
    for (const args of [{ path: "clip.mp4" }, { method: "probe" }, { method: "probe", path: "clip.mp4", to: "x" }]) {
      expect(fileReadInput.safeParse(args).success).toBe(false)
    }
    expect(fileReadInput.safeParse({ method: "count", path: "clip.mp4" }).success).toBe(false)
  })

  test("say of each method what it costs to ask for", () => {
    const { properties } = z.toJSONSchema(fileReadInput, { io: "input" })
    expect(properties?.method).toMatchObject({ enum: ["probe", "decode"] })
    const said = (properties?.method as { description: string }).description
    expect(said).toContain("It counts nothing, and decodes no file to its end.")
    expect(said).toContain("takes as long as the file is long")
  })

  test("name the lists the limit caps", () => {
    expect(CUT_LISTS).toEqual(["streams", "images", "decoded", "reported"])
    const { properties } = z.toJSONSchema(fileReadInput, { io: "input" })
    expect(properties?.limit).toMatchObject({
      description:
        "The most entries each of `streams`, `images`, `decoded` and `reported` holds, 1 to 200; 50 by default. What is left out is counted under `cut`.",
    })
  })
})

describe("the form of a result", () => {
  test("holds what every result does, and each part a read adds", () => {
    expect(takes({})).toBe(true)
    expect(takes({ declared_bytes: 4729 })).toBe(true)
    expect(takes({ absent: { declared_bytes: "The header gives a length no file has." } })).toBe(true)
    expect(takes({ picture: { width: 20, height: 12, frames: 1, transparency: "none" }, note: PICTURE_NOTE })).toBe(
      true,
    )
    expect(
      takes({ picture: { root: { width: "20mm", absent: { height: "The root element writes no `height`." } } } }),
    ).toBe(true)
    const stream = { index: 0, type: "video", codec: "h264", width: 64, height: 48, absent: { field_order: "x" } }
    expect(
      takes({ container: { duration: { seconds: 1 }, bit_rate: 37_832 }, stream_count: 1, streams: [stream] }),
    ).toBe(true)
    expect(takes({ cut: { streams: 2, images: 1, reported: 3 } })).toBe(true)
  })

  test("holds what a decode adds: each stream it counted, and how the decoding ended", () => {
    const time = { ticks: 1024, seconds: 0.1 }
    const video = {
      index: 0,
      type: "video",
      codec: "h264",
      attached_picture: false,
      frames: 9,
      header_frames: 30,
      time_base: { num: 1, den: 10240 },
      first_frame: { ticks: 0, seconds: 0 },
      last_frame: { ticks: 11264, seconds: 1.1 },
      spacing: { even: false, shortest: time, longest: { ticks: 4096, seconds: 0.4 } },
    }
    const sound = { index: 1, type: "audio", samples: 0, channels: 2, absent: { sample_rate: "x" } }
    const decode = { method: "decode", note: DECODE_NOTE }
    expect(takes({ ...decode, stream_count: 2, decoded: [video, sound], ended: "end_of_file" })).toBe(true)
    expect(takes({ ...decode, decoded: [], ended: "time_limit", cut: { decoded: 3, not_run: 30 } })).toBe(true)
    expect(takes({ ...decode, decoded: [{ index: 0, type: "video", frames: 0 }], ended: "failed" })).toBe(true)
    expect(takes({ ...decode, decoded: [{ ...video, first_frame: { ticks: -1024, seconds: -0.1 } }] })).toBe(true)
  })

  test("takes of a decode only what it names: no other end, no other type, and no line of the program", () => {
    expect(takes({ ended: "done" })).toBe(false)
    expect(takes({ decoded: [{ index: 0, type: "subtitle" }] })).toBe(false)
    expect(takes({ decoded: [{ index: 0, type: "video", lines: 10 }] })).toBe(false)
    expect(takes({ decoded: [{ index: 0, type: "video", frames: -1 }] })).toBe(false)
    expect(takes({ decoded: [{ index: 0, type: "video", header_frames: 0 }] })).toBe(false)
    expect(takes({ decoded: [{ index: 0, type: "audio", sample_rate: 0 }] })).toBe(false)
    expect(takes({ decoded: [{ index: 0, type: "video", spacing: { even: true } }] })).toBe(false)
    expect(takes({ decoded: [{ index: 0, type: "video", first_frame: { ticks: 0.5, seconds: 0 } }] })).toBe(false)
  })

  test("takes no key it does not name, at the top or inside a part", () => {
    expect(takes({ title: "A title a person wrote" })).toBe(false)
    expect(takes({ streams: [{ index: 0, tags: { title: "A title a person wrote" } }] })).toBe(false)
    expect(takes({ container: { format_name: "mov" } })).toBe(false)
    expect(takes({ picture: { comment: "a note" } })).toBe(false)
    expect(takes({ cut: { failed: 1 } })).toBe(false)
  })

  test("takes no number that stands for none: a size, a rate or a count of 0", () => {
    for (const stream of [{ width: 0 }, { height: 0 }, { header_frames: 0 }, { sample_rate: 0 }, { bit_rate: 0 }]) {
      expect([stream, takes({ streams: [{ index: 0, ...stream }] })]).toEqual([stream, false])
    }
    expect(takes({ container: { bit_rate: 0 } })).toBe(false)
    expect(takes({ picture: { width: 0, height: 12 } })).toBe(false)
    expect(takes({ streams: [{ index: 0, nominal_frame_rate: { num: 0, den: 0 } }] })).toBe(false)
    expect(takes({ cut: { streams: 0 } })).toBe(false)
  })

  test("takes a word of 64 characters where a name is read, and no longer one", () => {
    expect(takes({ streams: [{ index: 0, codec: "a".repeat(64) }] })).toBe(true)
    expect(takes({ streams: [{ index: 0, codec: "a".repeat(65) }] })).toBe(false)
  })

  test("names only the kinds, the types and the reasons there are", () => {
    expect(takes({ kind: "avif" })).toBe(false)
    expect(takes({ streams: [{ index: 0, type: "unknown" }] })).toBe(false)
    expect(takes({ streams: [{ index: 0, field_order: "sideways" }] })).toBe(false)
    expect(takes({ not_run: [{ what: "container", reason: "no_luck", detail: "x" }] })).toBe(false)
    expect(takes({ not_run: [{ what: "picture", reason: "time_limit", detail: "x" }] })).toBe(true)
    expect(takes({ failed: [{ what: "container", reason: "program_failed", program: "ffprobe", detail: "x" }] })).toBe(
      true,
    )
    expect(takes({ failed: [{ what: "picture", reason: "program_failed", detail: "x" }] })).toBe(false)
  })

  test("names a decode, and the one stream of it, among what was not run and what failed", () => {
    expect(takes({ not_run: [{ what: "decode", reason: "nothing_to_decode", detail: "x" }] })).toBe(true)
    const lacking = { what: "decode", index: 2, reason: "build_lacks", program: "ffmpeg", detail: "x" }
    expect(takes({ not_run: [{ ...lacking, lacks: ["decoder for codec prores"] }, lacking] })).toBe(true)
    expect(takes({ not_run: [{ ...lacking, index: -1 }] })).toBe(false)
    expect(takes({ failed: [{ what: "decode", reason: "unreadable_output", program: "ffmpeg", detail: "x" }] })).toBe(
      true,
    )
    expect(takes({ failed: [{ what: "decode", reason: "nothing_to_decode", detail: "x" }] })).toBe(false)
  })

  test("is written as a JSON schema that closes every object", () => {
    const schema = z.toJSONSchema(fileReadOutput)
    expect(schema.additionalProperties).toBe(false)
    expect(schema.properties?.container).toMatchObject({ additionalProperties: false })
    expect(schema.properties?.streams).toMatchObject({ items: { additionalProperties: false } })
    expect(schema.properties?.picture).toMatchObject({ additionalProperties: false })
    expect(schema.properties?.decoded).toMatchObject({
      items: { additionalProperties: false, properties: { spacing: { additionalProperties: false } } },
    })
  })
})
