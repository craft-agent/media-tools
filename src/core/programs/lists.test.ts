import { describe, expect, test } from "bun:test"
import { parseFilters, parseFlagged, parseProtocols, parseVersion } from "./lists"
import { printed } from "./programs.testing"

const OLD = "ffmpeg-4.4.2"
const MID = "ffmpeg-7.1.6"
const NEW = "ffmpeg-8.1.2"

const sorted = (names: ReadonlySet<string> | undefined) => (names === undefined ? undefined : [...names].sort())
/** The words of a line, which is how a test writes the names it expects. */
const words = (line: string) => line.split(" ")

describe("the version a build gives", () => {
  test("is the text after the program's name, whoever built it", () => {
    expect(parseVersion("ffmpeg", printed(OLD, "ffmpeg-version"))).toBe("4.4.2-0ubuntu0.22.04.1")
    expect(parseVersion("ffprobe", printed(MID, "ffprobe-version"))).toBe("7.1.6-0+deb13u1")
    expect(parseVersion("ffmpeg", printed(NEW, "ffmpeg-version"))).toBe("8.1.2")
    expect(parseVersion("ffmpeg", "ffmpeg version N-119856-gbe46370941 Copyright (c) 2000-2025\n")).toBe(
      "N-119856-gbe46370941",
    )
  })

  test("is read from the first line of rsvg-convert, whatever follows it", () => {
    expect(parseVersion("rsvg-convert", printed("rsvg-convert-2.52.5", "version"))).toBe("2.52.5")
    expect(parseVersion("rsvg-convert", printed("rsvg-convert-2.62.3", "version"))).toBe("2.62.3")
  })

  test("is not read from another program's line, or from none", () => {
    expect(parseVersion("ffmpeg", printed(MID, "ffprobe-version"))).toBeUndefined()
    expect(parseVersion("ffmpeg", "")).toBeUndefined()
    expect(parseVersion("ffmpeg", "ffmpeg version ")).toBeUndefined()
    expect(parseVersion("ffmpeg", "usage: ffmpeg [options]\nffmpeg version 8.1.2\n")).toBeUndefined()
  })
})

describe("the protocols a build lists", () => {
  test("are told apart by direction", () => {
    const protocols = parseProtocols(printed(OLD, "protocols"))
    expect(sorted(protocols?.input)).toEqual(["concat", "crypto", "file", "pipe"])
    expect(sorted(protocols?.output)).toEqual(["file", "pipe", "tee"])
  })

  test("hold fd from FFmpeg 6 on, and not before", () => {
    expect(parseProtocols(printed(OLD, "protocols"))?.input.has("fd")).toBe(false)
    expect(parseProtocols(printed(MID, "protocols"))?.input.has("fd")).toBe(true)
    expect(parseProtocols(printed(NEW, "protocols"))?.input.has("fd")).toBe(true)
  })

  test("are not read from a text that is no list of them", () => {
    expect(parseProtocols("ffmpeg: unrecognized option\n  file\n")).toBeUndefined()
    expect(parseProtocols("")).toBeUndefined()
    expect(parseProtocols("Input:\n  file\n")).toBeUndefined()
  })

  test("may be none in a list that is one", () => {
    const protocols = parseProtocols("Supported file protocols:\nInput:\nOutput:\n")
    expect(sorted(protocols?.input)).toEqual([])
    expect(sorted(protocols?.output)).toEqual([])
  })
})

describe("the formats and the codecs a build lists", () => {
  const demuxers = words("3g2 3gp aac flac lavfi m4a matroska mj2 mov mp4 png_pipe wav webm")
  const muxers = words("matroska mp4 rawvideo sdl sdl2 wav webp")

  test("are read past two flags, as FFmpeg 4.4 prints them", () => {
    expect(sorted(parseFlagged(printed(OLD, "demuxers")))).toEqual(demuxers)
    expect(sorted(parseFlagged(printed(OLD, "muxers")))).toEqual(muxers)
  })

  test("are read past three flags, one of them a device's, as FFmpeg 7.1 prints them", () => {
    expect(printed(MID, "demuxers")).toContain(" D d lavfi")
    expect(sorted(parseFlagged(printed(MID, "demuxers")))).toEqual(demuxers)
    expect(printed(MID, "muxers")).toContain("  Ed sdl,sdl2")
    expect(sorted(parseFlagged(printed(MID, "muxers")))).toEqual(muxers)
  })

  test("are read past the six flags of a codec, with a name that holds a dash", () => {
    for (const build of [OLD, MID, NEW]) {
      expect(sorted(parseFlagged(printed(build, "decoders")))).toEqual(words("aac flac h264 libvpx-vp9 pcm_s16le png"))
    }
  })

  test("show what one build has and another lacks", () => {
    expect(sorted(parseFlagged(printed(MID, "encoders")))).toEqual(["aac", "libwebp", "libx264", "pcm_s16le", "png"])
    expect(sorted(parseFlagged(printed(NEW, "encoders")))).toEqual(["aac", "libx264", "pcm_s16le", "png"])
  })

  test("take nothing above the rule for a name", () => {
    const names = parseFlagged(printed(MID, "demuxers"))
    for (const word of ["Formats:", "D..", "=", "Demuxing", "---"]) expect(names?.has(word)).toBe(false)
  })

  test("are not read from a text without the rule, and may be none below one", () => {
    expect(parseFlagged("Unrecognized option 'demuxers'.\n D   wav   WAV\n")).toBeUndefined()
    expect(parseFlagged("")).toBeUndefined()
    expect(sorted(parseFlagged("Encoders:\n V..... = Video\n ------\n"))).toEqual([])
  })
})

describe("the filters a build lists", () => {
  const all = ["amix", "anullsrc", "aresample", "drawtext", "overlay", "scale", "subtitles"]

  test("are read past three flags, as FFmpeg 4.4 and 7.1 print them", () => {
    expect(sorted(parseFilters(printed(OLD, "filters")))).toEqual(all)
    expect(sorted(parseFilters(printed(MID, "filters")))).toEqual(all)
  })

  test("are read past two flags, as FFmpeg 8.0 prints them", () => {
    expect(printed("ffmpeg-8.0.1", "filters")).toContain(" T. drawtext")
    expect(sorted(parseFilters(printed("ffmpeg-8.0.1", "filters")))).toEqual(all)
  })

  test("are read below the rule FFmpeg 8.1 prints, from a build that lacks two of them", () => {
    expect(printed(NEW, "filters")).toContain("  ------")
    expect(sorted(parseFilters(printed(NEW, "filters")))).toEqual(["amix", "anullsrc", "aresample", "overlay", "scale"])
  })

  test("take no line of the legend for a filter", () => {
    const names = parseFilters(printed(NEW, "filters"))
    for (const word of ["=", "T..", "A", "|", "------"]) expect(names?.has(word)).toBe(false)
  })

  test("are not read from a text without the heading, and may be none below it", () => {
    expect(parseFilters("usage: ffmpeg [options]\n .. scale   V->V   Scale the input video size.\n")).toBeUndefined()
    expect(parseFilters("")).toBeUndefined()
    expect(sorted(parseFilters("Filters:\n  T.. = Timeline support\n"))).toEqual([])
  })
})
