import { describe, expect, test } from "bun:test"
import { bytesOf, tellBy } from "../file.testing"
import { frames } from "./frames"

/** A frame of `length` bytes that starts with `header`, the rest of it zeros. */
const frame = (header: readonly number[], length: number) => bytesOf(header, new Uint8Array(length - header.length))

/** MPEG-1 Layer III at 128 kb/s and 44,100 samples a second: 417 bytes a frame, 418 when it is padded. */
const MP3 = frame([0xff, 0xfb, 0x90, 0x00], 417)
const MP3_PADDED = frame([0xff, 0xfb, 0x92, 0x00], 418)
/** MPEG-2 Layer III at 64 kb/s and 22,050 samples a second, and MPEG-2.5 at 32 kb/s and 11,025: 208 bytes a frame. */
const MP3_V2 = frame([0xff, 0xf3, 0x80, 0x00], 208)
const MP3_V25 = frame([0xff, 0xe3, 0x40, 0x00], 208)

/** An ID3v2 tag that holds `length` bytes: of version 2.3, or of 2.4 with the footer that version may have. */
function tag(length: number, footer = false): Uint8Array {
  const version = footer ? 4 : 3
  const sizes = [length >> 21, length >> 14, length >> 7, length].map((part) => part & 0x7f)
  const header = bytesOf("ID3", version, 0, footer ? 0x10 : 0, sizes)
  return bytesOf(header, new Uint8Array(length), footer ? bytesOf("3DI", version, 0, 0x10, sizes) : [])
}

type Adts = { profile?: number; rate?: number; channels?: number; checksum?: boolean }

/** The header of an ADTS frame that says it takes `length` bytes: AAC LC at 44,100 samples a second in two channels unless told otherwise. */
function adtsHeader(length: number, { profile = 1, rate = 4, channels = 2, checksum = false }: Adts = {}): number[] {
  return [
    0xff,
    checksum ? 0xf0 : 0xf1,
    (profile << 6) | (rate << 2) | (channels >> 2),
    ((channels & 0b11) << 6) | (length >> 11),
    (length >> 3) & 0xff,
    ((length & 0b111) << 5) | 0x1f,
    0xfc,
  ]
}

/** An ADTS frame of `length` bytes. */
const adts = (length: number, how: Adts = {}) => frame(adtsHeader(length, how), Math.max(length, 7))

describe("an MP3", () => {
  test("is told by two frames in a row, of each version", async () => {
    expect(await tellBy(frames, bytesOf(MP3, MP3, MP3))).toEqual({ kind: "mp3" })
    expect(await tellBy(frames, bytesOf(MP3_PADDED, MP3))).toEqual({ kind: "mp3" })
    expect(await tellBy(frames, bytesOf(MP3_V2, MP3_V2))).toEqual({ kind: "mp3" })
    expect(await tellBy(frames, bytesOf(MP3_V25, MP3_V25))).toEqual({ kind: "mp3" })
  })

  test("is told by one frame that ends where the file does", async () => {
    expect(await tellBy(frames, MP3)).toEqual({ kind: "mp3" })
    expect(await tellBy(frames, bytesOf(MP3, 0))).toBeUndefined()
    expect(await tellBy(frames, MP3.subarray(0, -1))).toBeUndefined()
  })

  test("is told after the tags it starts with, however long they are", async () => {
    expect(await tellBy(frames, bytesOf(tag(44), MP3, MP3))).toEqual({ kind: "mp3" })
    expect(await tellBy(frames, bytesOf(tag(0), tag(300, true), MP3, MP3))).toEqual({ kind: "mp3" })
    // The frames lie past the head a rule is handed.
    expect(await tellBy(frames, bytesOf(tag(70_000), MP3, MP3), 4096)).toEqual({ kind: "mp3" })
    expect(await tellBy(frames, bytesOf(MP3, MP3), 2)).toEqual({ kind: "mp3" })
  })

  test("is not told where the second frame is of another stream, or is none", async () => {
    expect(await tellBy(frames, bytesOf(MP3, MP3_V2))).toBeUndefined()
    expect(await tellBy(frames, bytesOf(MP3, new Uint8Array(417)))).toBeUndefined()
    expect(await tellBy(frames, bytesOf(MP3_PADDED, 0, MP3))).toBeUndefined()
  })

  test("is not told by a frame of another layer, of no fixed bit rate or of a value no frame has", async () => {
    for (const header of [
      [0xff, 0xfd, 0x90, 0x00], // Layer II
      [0xff, 0xff, 0x90, 0x00], // Layer I
      [0xff, 0xfb, 0x00, 0x00], // no fixed bit rate
      [0xff, 0xfb, 0xf0, 0x00], // a bit rate that is none
      [0xff, 0xfb, 0x9c, 0x00], // a sample rate that is none
      [0xff, 0xeb, 0x90, 0x00], // a version that is none
      [0xff, 0xfb, 0x90, 0x02], // an emphasis that is none
      [0xfe, 0xfb, 0x90, 0x00],
    ]) {
      const one = frame(header, 417)
      expect(await tellBy(frames, bytesOf(one, one))).toBeUndefined()
    }
  })

  test("is not looked for after a footer that a tag of version 2.3 cannot have", async () => {
    const claimed = bytesOf("ID3", 3, 0, 0x10, 0, 0, 0, 0, new Uint8Array(10))
    expect(await tellBy(frames, bytesOf(claimed, MP3, MP3))).toBeUndefined()
    expect(await tellBy(frames, bytesOf(claimed.subarray(0, 10), MP3, MP3))).toEqual({ kind: "mp3" })
  })

  test("is not told by a tag alone, or by what only starts as a tag", async () => {
    expect(await tellBy(frames, tag(100))).toBeUndefined()
    expect(await tellBy(frames, bytesOf("ID3", 3, 0, 0, 0, 0, 0x80, 0, MP3, MP3))).toBeUndefined()
    expect(await tellBy(frames, bytesOf("ID3", 0xff, 0, 0, 0, 0, 0, 0, MP3, MP3))).toBeUndefined()
    expect(await tellBy(frames, bytesOf())).toBeUndefined()
  })

  test("is not looked for past more tags than a file holds", async () => {
    const tags = (count: number) => bytesOf(...Array.from({ length: count }, () => tag(0)))
    expect(await tellBy(frames, bytesOf(tags(8), MP3, MP3))).toEqual({ kind: "mp3" })
    expect(await tellBy(frames, bytesOf(tags(9), MP3, MP3))).toBeUndefined()
  })
})

describe("an AAC in ADTS", () => {
  test("is told by two frames in a row, with a checksum or without", async () => {
    expect(await tellBy(frames, bytesOf(adts(140), adts(133)))).toEqual({ kind: "adts" })
    expect(await tellBy(frames, bytesOf(adts(9, { checksum: true }), adts(40, { checksum: true })))).toEqual({
      kind: "adts",
    })
    expect(await tellBy(frames, bytesOf(adts(8191), adts(7)))).toEqual({ kind: "adts" })
  })

  test("is told by one frame that ends where the file does, and after a tag", async () => {
    expect(await tellBy(frames, adts(140))).toEqual({ kind: "adts" })
    expect(await tellBy(frames, bytesOf(tag(20), adts(140), adts(140)))).toEqual({ kind: "adts" })
  })

  test("is not told where the second frame is of another stream", async () => {
    for (const other of [{ profile: 0 }, { rate: 3 }, { channels: 1 }]) {
      expect(await tellBy(frames, bytesOf(adts(140), adts(140, other)))).toBeUndefined()
    }
    expect(await tellBy(frames, bytesOf(adts(140), new Uint8Array(140)))).toBeUndefined()
  })

  test("is not told by a frame shorter than its own header, or of a sample rate that is none", async () => {
    expect(await tellBy(frames, bytesOf(adtsHeader(6), adts(140)))).toBeUndefined()
    expect(await tellBy(frames, bytesOf(adts(8, { checksum: true }), adts(40)))).toBeUndefined()
    expect(await tellBy(frames, bytesOf(adts(140, { rate: 13 }), adts(140, { rate: 13 })))).toBeUndefined()
  })

  test("is told by the profile MPEG-4 has and MPEG-2 has not, only as MPEG-4", async () => {
    const one = adts(140, { profile: 3 })
    expect(await tellBy(frames, bytesOf(one, one))).toEqual({ kind: "adts" })
    // The same header with the bit that says MPEG-2.
    const older = bytesOf(one)
    older[1] = older[1]! | 0x08
    expect(await tellBy(frames, bytesOf(older, older))).toBeUndefined()
  })

  test("is told apart from an MP3 by the layer its header gives", async () => {
    expect(await tellBy(frames, bytesOf(adts(417), MP3))).toBeUndefined()
    expect(await tellBy(frames, bytesOf(MP3, adts(140)))).toBeUndefined()
  })
})
