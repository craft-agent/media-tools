import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { openJudged } from "../judged"
import { be, bytesOf, fixture, sparse } from "./file.testing"
import { KINDS, type Kind } from "./kinds"
import { sourceOf, sourceOfBytes } from "./source"
import { HEAD_BYTES, tellKind } from "./tell"

/** The fixture of each kind, and the kind its bytes say it is; `fixtures/README.md` says how each was made. */
const FIXTURES: Readonly<Record<string, Kind>> = {
  "still.png": "png",
  "still.jpg": "jpeg",
  "still.gif": "gif",
  "still.webp": "webp",
  "icons.ico": "ico",
  "mark.svg": "svg",
  "tone.wav": "wav",
  "tone-rf64.wav": "wav",
  "tone.flac": "flac",
  "tone.mp3": "mp3",
  "tone-bare.mp3": "mp3",
  "tone.aac": "adts",
  "tone.ogg": "ogg",
  "clip.mp4": "mp4",
  "clip.mov": "quicktime",
  "clip.mkv": "matroska",
  "clip.webm": "webm",
  "tone-24.wav": "wav",
  "tone-six.wav": "wav",
  "tone-piped.wav": "wav",
  "tone-24.flac": "flac",
  "cover.mp3": "mp3",
  "sound.m4a": "mp4",
  "silent.mp4": "mp4",
  "turned-90.mp4": "mp4",
  "tilted.mp4": "mp4",
  "fragments.mp4": "mp4",
  "cut.mp4": "mp4",
  "subtitled.mp4": "mp4",
  "subtitled.mkv": "matroska",
  "uneven.mkv": "matroska",
  "tone-piped.mkv": "matroska",
}

const NO_KIND =
  "The file is none of the kinds the tools read: PNG, JPEG, GIF, WebP, ICO, SVG, WAV, FLAC, MP3, AAC in ADTS, Ogg, MP4, QuickTime, Matroska or WebM. A kind is told from a file's bytes, never from its name."

const tell = (bytes: Uint8Array) => tellKind(sourceOfBytes(bytes))
const refusal = (bytes: Uint8Array) => tell(bytes).catch((error: unknown) => error)

describe("the kind of a file", () => {
  test("is told for a file of each kind that a program wrote", async () => {
    for (const [name, kind] of Object.entries(FIXTURES)) expect([name, await tell(fixture(name))]).toEqual([name, kind])
    expect([...new Set(Object.values(FIXTURES))].sort()).toEqual([...KINDS].sort())
  })

  test("is told from what follows a head as long as a rule is handed", async () => {
    // A movie whose `moov` lies after more data than the head holds.
    const data = bytesOf(be(8 + HEAD_BYTES, 4), "mdat", new Uint8Array(HEAD_BYTES))
    const movie = bytesOf(be(16, 4), "ftypisom", be(0, 4), data, be(8, 4), "moov")
    expect(await tell(movie)).toBe("mp4")
  })

  test("is none for a still picture in the boxes of an MP4, which says what it came close to", async () => {
    expect(await refusal(fixture("still.avif"))).toMatchObject({
      code: "invalid_argument",
      message: `${NO_KIND} It has the boxes of an MP4 and no whole \`moov\` box among them: a still picture in those boxes (AVIF, HEIF) is not read, and neither is a movie that ends before the end of its \`moov\`.`,
    })
  })

  test("is an SVG whose first comment starts with the letters of a box's type", async () => {
    expect(await tell(bytesOf("<!--moov--><svg xmlns='http://www.w3.org/2000/svg'/>"))).toBe("svg")
    expect(await tell(bytesOf("<!--free--><svg xmlns='http://www.w3.org/2000/svg'/>"))).toBe("svg")
  })

  test("is none for what is no media file, in the same words whatever it holds", async () => {
    const script = "ffconcat version 1.0\nfile '/etc/passwd'\n"
    for (const bytes of [
      bytesOf(),
      bytesOf("just words\n"),
      bytesOf(script),
      bytesOf("#EXTM3U\n#EXTINF:1,\nclip.mp4\n"),
      bytesOf("%PDF-1.7\n"),
      bytesOf("PK", 3, 4, new Uint8Array(40)),
      new Uint8Array(4096),
      bytesOf("<html><svg/></html>"),
    ]) {
      expect(await refusal(bytes)).toMatchObject({ code: "invalid_argument", message: NO_KIND })
    }
  })

  test("is none for a file cut down to less than tells it", async () => {
    for (const [name, bytes] of [
      ["still.png", 7],
      ["tone.mp3", 60],
      ["tone.aac", 100],
      ["clip.mkv", 20],
      ["icons.ico", 300],
      ["mark.svg", 50],
    ] as const) {
      const error = await refusal(fixture(name).subarray(0, bytes))
      expect([name, error]).toEqual([name, expect.objectContaining({ code: "invalid_argument" })])
    }
  })

  test("is none when the bytes fit more than one kind, rather than the first of them", async () => {
    // An EBML header whose length and first element spell `moov` where a box has its type. Read as a box, its first
    // four bytes are a length of 440,786,851 bytes, so a file of that length is a Matroska file and one whole box
    // that holds a movie. The header is 11,631 bytes, which an element of no meaning fills with zeros.
    const docType = bytesOf(0x42, 0x82, 0x88, "matroska")
    const start = bytesOf(0x1a, 0x45, 0xdf, 0xa3, "moov", 0x80, docType, 0xec, 0x6d, 0x5e)
    const both = sparse(0x1a45dfa3, { 0: start })
    expect(await tellKind(both).catch((error: unknown) => error)).toMatchObject({
      code: "invalid_argument",
      message: "The file's bytes fit more than one kind (Matroska and QuickTime), so it is read as none of them.",
    })
    // One byte shorter, the box is not whole, and the file is the Matroska file alone.
    expect(await tellKind(sparse(0x1a45dfa3 - 1, { 0: start }))).toBe("matroska")
  })
})

describe("the kind of a file a call may read", () => {
  let root: string

  beforeEach(() => {
    root = realpathSync.native(mkdtempSync(join(tmpdir(), "tell-")))
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  test("is told from the open file, whatever its name says", async () => {
    writeFileSync(join(root, "sound.wav"), fixture("clip.mkv"))
    writeFileSync(join(root, "list.mp4"), "ffconcat version 1.0\nfile sound.wav\n")
    const movie = await openJudged("sound.wav", { cwd: root })
    const list = await openJudged("list.mp4", { cwd: root })
    try {
      expect(await tellKind(sourceOf(movie))).toBe("matroska")
      expect(await tellKind(sourceOf(list)).catch((error: unknown) => error)).toMatchObject({ message: NO_KIND })
    } finally {
      await movie.close()
      await list.close()
    }
  })
})
