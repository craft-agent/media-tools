import { describe, expect, test } from "bun:test"
import { DEMUXERS } from "../programs/run"
import { ANIMATED_PNG_DEMUXER, DEMUXER_OF, isPicture, KIND_NAMES, KINDS, listKinds, PICTURE_KINDS } from "./kinds"

describe("the kinds of file", () => {
  test("are each named once, by a word a tool ID could hold", () => {
    expect(new Set(KINDS).size).toBe(KINDS.length)
    for (const kind of KINDS) expect(kind).toMatch(/^[a-z][a-z0-9]*$/)
  })

  test("each have a name for a person", () => {
    expect(Object.keys(KIND_NAMES).sort()).toEqual([...KINDS].sort())
    expect(new Set(Object.values(KIND_NAMES)).size).toBe(KINDS.length)
  })

  test("each have the demuxer that reads them, but the SVG, which is drawn", () => {
    expect(DEMUXER_OF).toEqual({
      png: "png_pipe",
      jpeg: "jpeg_pipe",
      gif: "gif",
      webp: "webp_pipe",
      ico: "ico",
      wav: "wav",
      flac: "flac",
      mp3: "mp3",
      adts: "aac",
      ogg: "ogg",
      mp4: "mov",
      quicktime: "mov",
      matroska: "matroska",
      webm: "matroska",
    })
    expect(Object.keys(DEMUXER_OF).sort()).toEqual(KINDS.filter((kind) => kind !== "svg").sort())
  })

  test("leave no demuxer of the closed list without a kind: a PNG has a second, for its frames", () => {
    expect(ANIMATED_PNG_DEMUXER).toBe("apng")
    expect([...new Set([...Object.values(DEMUXER_OF), ANIMATED_PNG_DEMUXER])].sort()).toEqual([...DEMUXERS].sort())
  })

  test("are pictures or not: the six whose headers the package reads itself", () => {
    expect(KINDS.filter(isPicture)).toEqual(["png", "jpeg", "gif", "webp", "ico", "svg"])
    expect([...PICTURE_KINDS]).toEqual(KINDS.filter(isPicture))
  })

  test("are listed as a sentence lists them", () => {
    expect(listKinds(["png"], "or")).toBe("PNG")
    expect(listKinds(["mp4", "quicktime"], "and")).toBe("MP4 and QuickTime")
    expect(listKinds(["png", "adts", "webm"], "or")).toBe("PNG, AAC in ADTS or WebM")
    expect(listKinds([], "or")).toBe("")
  })
})
