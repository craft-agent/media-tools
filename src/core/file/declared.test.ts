import { describe, expect, test } from "bun:test"
import { declaredLength, type Declared } from "./declared"
import { be, bytesOf, fixture, le, sparse } from "./file.testing"
import type { Kind } from "./kinds"
import { sourceOfBytes, type ByteSource } from "./source"
import { readHead, tellKind } from "./tell"
import { MAX_BOXES } from "./tell/boxes"

/** What a file of these bytes declares its length to be, told as the kind its bytes say it is. */
async function declaredOf(bytes: Uint8Array): Promise<Declared | undefined> {
  const source = sourceOfBytes(bytes)
  return declaredLength(await tellKind(source), await readHead(source), source)
}

/** What a file declares when it is read as `kind`. */
async function declaredAs(kind: Kind, source: ByteSource | Uint8Array): Promise<Declared | undefined> {
  const from = source instanceof Uint8Array ? sourceOfBytes(source) : source
  return declaredLength(kind, await readHead(from), from)
}

/** A box: its length in four bytes, its type, and what it holds. */
const box = (type: string, ...held: readonly (number | string | ArrayLike<number>)[]) => {
  const payload = bytesOf(...held)
  return bytesOf(be(8 + payload.length, 4), type, payload)
}

/** A WAV's first twelve bytes, with the length its header gives. */
const riff = (length: number) => bytesOf("RIFF", le(length, 4), "WAVE")

/** A header whose length is kept in 64 bits, as its lower and its upper half. */
const rf64 = (lower: number, upper: number) =>
  bytesOf("RF64", le(0xffff_ffff, 4), "WAVE", "ds64", le(28, 4), le(lower, 4), le(upper, 4))

/** The bytes of the EBML header that `matroska` writes. */
const HEADER_BYTES = 16

/** An EBML header of a Matroska file, then the start of a segment with the bytes of its length. */
function matroska(...segmentLength: readonly number[]): Uint8Array {
  const docType = bytesOf(0x42, 0x82, 0x88, "matroska")
  return bytesOf(0x1a, 0x45, 0xdf, 0xa3, 0x80 | docType.length, docType, 0x18, 0x53, 0x80, 0x67, segmentLength)
}

describe("the length a container declares", () => {
  test("is the file's size for a whole file of each kind that declares one", async () => {
    const whole = [
      ...["clip.mp4", "clip.mov", "silent.mp4", "fragments.mp4", "sound.m4a", "subtitled.mp4"],
      ...["tone.wav", "tone-rf64.wav", "tone-24.wav", "tone-six.wav"],
      ...["clip.mkv", "clip.webm", "uneven.mkv", "subtitled.mkv"],
    ]
    for (const name of whole) {
      const bytes = fixture(name)
      expect([name, await declaredOf(bytes)]).toEqual([name, { bytes: bytes.length }])
    }
  })

  test("is more than the file's size for a file that ends early", async () => {
    const cut = fixture("cut.mp4")
    expect(cut.length).toBe(2172)
    expect(await declaredOf(cut)).toEqual({ bytes: 2715 })
    const wav = fixture("tone.wav")
    expect(await declaredAs("wav", wav.subarray(0, 1000))).toEqual({ bytes: wav.length })
    const mkv = fixture("clip.mkv")
    expect(await declaredAs("matroska", mkv.subarray(0, 1000))).toEqual({ bytes: mkv.length })
  })

  test("is none for the kinds whose container declares no length", async () => {
    for (const name of ["tone.flac", "tone.mp3", "tone.aac", "tone.ogg", "still.png", "animated.gif", "mark.svg"]) {
      expect([name, await declaredOf(fixture(name))]).toEqual([name, undefined])
    }
  })
})

describe("the length a WAV declares", () => {
  test("is the length its header gives and the eight bytes before it", async () => {
    expect(await declaredAs("wav", riff(36))).toEqual({ bytes: 44 })
    // What follows the bytes the header counts belongs to none of them.
    expect(await declaredAs("wav", bytesOf(riff(4), new Uint8Array(100)))).toEqual({ bytes: 12 })
  })

  test("is none where the header was written before the length was known", async () => {
    const unknown = { absent: "The header was written before the file's length was known." }
    expect(await declaredOf(fixture("tone-piped.wav"))).toEqual(unknown)
    expect(await declaredAs("wav", riff(0xffff_ffff))).toEqual(unknown)
    expect(await declaredAs("wav", riff(0))).toEqual(unknown)
  })

  test("is the length of 64 bits where the file keeps one", async () => {
    expect(await declaredAs("wav", rf64(4072, 0))).toEqual({ bytes: 4080 })
    // Five gibibytes, which 32 bits do not count.
    expect(await declaredAs("wav", rf64(0x4000_0000, 1))).toEqual({ bytes: 5_368_709_128 })
    const none = { absent: "The header holds no lengths of 64 bits where a file of this form keeps them." }
    expect(await declaredAs("wav", bytesOf("RF64", le(0xffff_ffff, 4), "WAVE", "fmt ", le(16, 4)))).toEqual(none)
    expect(await declaredAs("wav", bytesOf("RF64", le(0xffff_ffff, 4), "WAVE", "ds64", le(28, 4)))).toEqual(none)
    // The chunk says it holds nothing, so the bytes after it are no length of its own.
    const empty = bytesOf("RF64", le(0xffff_ffff, 4), "WAVE", "ds64", le(0, 4), le(4072, 4), le(0, 4))
    expect(await declaredAs("wav", empty)).toEqual(none)
  })

  test("is none where the length of 64 bits was never written, or is more than a file has", async () => {
    expect(await declaredAs("wav", rf64(0, 0))).toEqual({
      absent: "The header was written before the file's length was known.",
    })
    const more = { absent: "The header gives a length no file has." }
    expect(await declaredAs("wav", rf64(0, 0xffff_ffff))).toEqual(more)
    // The largest whole number a number holds: with the eight bytes before it, it is one no longer.
    expect(await declaredAs("wav", rf64(0xffff_ffff, 0x001f_ffff))).toEqual(more)
    expect(await declaredAs("wav", rf64(0xffff_fff7, 0x001f_ffff))).toEqual({ bytes: Number.MAX_SAFE_INTEGER })
  })

  test("is none where the file ends inside its header", async () => {
    expect(await declaredAs("wav", bytesOf("RIFF", 0, 0))).toEqual({ absent: "The file ends inside its header." })
  })
})

describe("the length the boxes of an MP4 declare", () => {
  const moov = box("moov", new Uint8Array(20))

  test("is where the last top-level box says it ends", async () => {
    const whole = bytesOf(box("ftyp", "isom", be(512, 4)), moov, box("mdat", new Uint8Array(40)))
    expect(await declaredAs("mp4", whole)).toEqual({ bytes: whole.length })
    expect(await declaredAs("mp4", whole.subarray(0, whole.length - 30))).toEqual({ bytes: whole.length })
    expect(await declaredAs("quicktime", bytesOf(moov, box("mdat", new Uint8Array(40))))).toEqual({ bytes: 76 })
  })

  test("is none where what follows the last whole box is no box: that may be a box the file ends inside", async () => {
    const none = { absent: "What follows the last whole box is no box, so the boxes declare no length." }
    const whole = bytesOf(box("ftyp", "isom", be(512, 4)), moov)
    expect(await declaredAs("mp4", bytesOf(whole, 1, 2, 3))).toEqual(none)
    expect(await declaredAs("mp4", bytesOf(whole, be(4, 4), "mdat", new Uint8Array(20)))).toEqual(none)
    // A box that gives its length in eight bytes, of which the file holds four.
    expect(await declaredAs("mp4", bytesOf(whole, be(1, 4), "mdat", be(0, 4)))).toEqual(none)
  })

  test("is none where the last box runs to the end of the file, which states no length", async () => {
    const none = { absent: "The last box runs to the end of the file, whatever length that is." }
    const open = bytesOf(moov, be(0, 4), "mdat", new Uint8Array(40))
    expect(await declaredAs("quicktime", open)).toEqual(none)
    expect(await declaredAs("quicktime", open.subarray(0, open.length - 30))).toEqual(none)
  })

  test("is the length a box gives in eight bytes, also past what memory holds", async () => {
    const long = (length: number) =>
      bytesOf(be(1, 4), "mdat", be(Math.floor(length / 2 ** 32), 4), be(length % 2 ** 32, 4))
    const source = (length: number) => sparse(28 + 1000, { 0: moov, 28: long(length) })
    expect(await declaredAs("quicktime", source(6_000_000_000))).toEqual({ bytes: 28 + 6_000_000_000 })
    // A box that says it ends past the largest whole number a number holds declares no length a result can give.
    expect(await declaredAs("quicktime", source(Number.MAX_SAFE_INTEGER))).toEqual({
      absent: "The header gives a length no file has.",
    })
    expect(await declaredAs("quicktime", source(Number.MAX_SAFE_INTEGER - 28))).toEqual({
      bytes: Number.MAX_SAFE_INTEGER,
    })
  })

  test("is none where the file holds more boxes than are walked, or starts with none", async () => {
    const many = bytesOf(...Array.from({ length: MAX_BOXES + 1 }, () => box("free")))
    expect(await declaredAs("mp4", many)).toEqual({
      absent: "The file holds more than 1024 top-level boxes, and no more are walked.",
    })
    expect(await declaredAs("mp4", bytesOf(1, 2, 3))).toEqual({ absent: "The file starts with no box." })
  })
})

describe("the length a Matroska file declares", () => {
  test("is where its segment says it ends", async () => {
    // The header, the segment's identifier, a length of one byte and 100 bytes of segment.
    expect(await declaredAs("matroska", matroska(0x80 | 100))).toEqual({ bytes: HEADER_BYTES + 4 + 1 + 100 })
    expect(await declaredAs("webm", matroska(0x40, 200))).toEqual({ bytes: HEADER_BYTES + 4 + 2 + 200 })
    expect(await declaredAs("matroska", matroska(0x01, 0, 0, 0, 0, 0, 1, 0))).toEqual({
      bytes: HEADER_BYTES + 4 + 8 + 256,
    })
  })

  test("is none where the segment's length is not known, as in a file written as a stream", async () => {
    const unknown = { absent: "The segment's length is not known: the file was written as a stream." }
    expect(await declaredOf(fixture("tone-piped.mkv"))).toEqual(unknown)
    expect(await declaredAs("matroska", matroska(0xff))).toEqual(unknown)
    expect(await declaredAs("matroska", matroska(0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff))).toEqual(unknown)
  })

  test("is none where the segment says it ends past the largest whole number a number holds", async () => {
    // A length of 2 to the power of 53 less one, in eight bytes.
    const most = matroska(0x01, 0x1f, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff)
    expect(await declaredAs("matroska", most)).toEqual({ absent: "The header gives a length no file has." })
  })

  test("passes over the elements that hold nothing where a writer left some before the segment", async () => {
    const start = matroska().subarray(0, HEADER_BYTES)
    const segment = [0x18, 0x53, 0x80, 0x67, 0x80 | 100]
    const padded = bytesOf(start, 0xec, 0x80 | 3, 1, 2, 3, 0xec, 0x80, segment, new Uint8Array(100))
    expect(await declaredAs("matroska", padded)).toEqual({ bytes: padded.length })
    const many = bytesOf(start, ...Array.from({ length: 9 }, () => [0xec, 0x80]), segment)
    expect(await declaredAs("matroska", many)).toEqual({ absent: "No segment stands where the header ends." })
    const eight = bytesOf(start, ...Array.from({ length: 8 }, () => [0xec, 0x80]), segment)
    expect(await declaredAs("matroska", eight)).toEqual({ bytes: eight.length + 100 })
    // An element of no known length, or one that runs past the file, leads to no segment.
    for (const lost of [bytesOf(start, 0xec, 0xff, segment), bytesOf(start, 0xec, 0x40, 200, segment)]) {
      expect(await declaredAs("matroska", lost)).toEqual({ absent: "No segment stands where the header ends." })
    }
  })

  test("is none where no segment stands after the header, or the header is not whole", async () => {
    const whole = matroska(0x80 | 100)
    const none = { absent: "No segment stands where the header ends." }
    expect(await declaredAs("matroska", whole.subarray(0, HEADER_BYTES))).toEqual(none)
    expect(await declaredAs("matroska", whole.subarray(0, HEADER_BYTES + 4))).toEqual(none)
    expect(await declaredAs("matroska", bytesOf(whole.subarray(0, HEADER_BYTES), 0xec, 0x80))).toEqual(none)
    expect(await declaredAs("matroska", whole.subarray(0, 10))).toEqual({ absent: "The header is not whole." })
  })
})
