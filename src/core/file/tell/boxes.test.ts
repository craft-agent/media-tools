import { describe, expect, test } from "bun:test"
import { be, bytesOf, sparse, tellBy, tellSource } from "../file.testing"
import { sourceOfBytes } from "../source"
import { boxes, MAX_BOXES, readBoxes } from "./boxes"

/** A box: its length in four bytes, its type, and what it holds. */
const box = (type: string, ...held: readonly (number | string | ArrayLike<number>)[]) => {
  const payload = bytesOf(...held)
  return bytesOf(be(8 + payload.length, 4), type, payload)
}

/** A box that gives its length in eight bytes, after its type. */
const longBox = (type: string, ...held: readonly (number | string | ArrayLike<number>)[]) => {
  const payload = bytesOf(...held)
  return bytesOf(be(1, 4), type, be(16 + payload.length, 8), payload)
}

/** What a `ftyp` box holds: a brand, a version, and the brands the file is also read as. */
const brands = (brand: string) => bytesOf(brand, be(512, 4), "isomiso2")
const ftyp = (brand: string) => box("ftyp", brands(brand))
const MOOV = box("moov", box("mvhd", new Uint8Array(20)))
const MDAT = box("mdat", new Uint8Array(40))

const NO_MOVIE = {
  almost:
    "It has the boxes of an MP4 and no whole `moov` box among them: a still picture in those boxes (AVIF, HEIF) is not read, and neither is a movie that ends before the end of its `moov`.",
}
const NO_BRAND = { almost: "It has the boxes of an MP4, and its `ftyp` box is too short to hold a brand." }

const walk = (bytes: Uint8Array, limit?: number) => readBoxes(bytes, sourceOfBytes(bytes), limit)

describe("a file of boxes", () => {
  test("is an MP4 when a whole moov is among its top-level boxes, before or after its data", async () => {
    expect(await tellBy(boxes, bytesOf(ftyp("isom"), MOOV, MDAT))).toEqual({ kind: "mp4" })
    expect(await tellBy(boxes, bytesOf(ftyp("mp42"), box("free"), MDAT, MOOV))).toEqual({ kind: "mp4" })
  })

  test("is an MP4 by any brand but QuickTime's, as a sound's and a 3GP's are", async () => {
    expect(await tellBy(boxes, bytesOf(ftyp("M4A "), MDAT, MOOV))).toEqual({ kind: "mp4" })
    expect(await tellBy(boxes, bytesOf(ftyp("3gp4"), MOOV, MDAT))).toEqual({ kind: "mp4" })
  })

  test("is a QuickTime by its brand, or by having no ftyp box", async () => {
    expect(await tellBy(boxes, bytesOf(ftyp("qt  "), box("wide"), MDAT, MOOV))).toEqual({ kind: "quicktime" })
    expect(await tellBy(boxes, bytesOf(MOOV, MDAT))).toEqual({ kind: "quicktime" })
    expect(await tellBy(boxes, bytesOf(box("wide"), MDAT, MOOV))).toEqual({ kind: "quicktime" })
  })

  test("reads the brand where the box's header ends, also one of sixteen bytes", async () => {
    expect(await tellBy(boxes, bytesOf(longBox("ftyp", brands("qt  ")), MOOV))).toEqual({ kind: "quicktime" })
    expect(await tellBy(boxes, bytesOf(longBox("ftyp", brands("isom")), MOOV))).toEqual({ kind: "mp4" })
  })

  test("is found its moov past the head a rule is handed", async () => {
    const bytes = bytesOf(ftyp("isom"), box("mdat", new Uint8Array(5000)), MOOV)
    expect(await tellBy(boxes, bytes, 64)).toEqual({ kind: "mp4" })
  })

  test("is found its moov after data of more than four gigabytes, whose length takes eight bytes", async () => {
    const data = 5 * 1024 ** 3
    const at = 24 + 16 + data
    const movie = sparse(at + MOOV.length, {
      0: ftyp("isom"),
      24: bytesOf(be(1, 4), "mdat", be(16 + data, 8)),
      [at]: MOOV,
    })
    expect(await tellSource(boxes, movie, 64)).toEqual({ kind: "mp4" })
    const walked = await readBoxes(await movie.read(0, 64), movie)
    expect(walked.boxes.slice(1)).toEqual([
      { type: "mdat", start: 24, length: 16 + data, header: 16 },
      { type: "moov", start: at, length: 36, header: 8 },
    ])
  })

  test("is told when the file ends inside the data that follows its moov", async () => {
    const cut = bytesOf(ftyp("isom"), MOOV, MDAT).subarray(0, -30)
    expect(await tellBy(boxes, cut)).toEqual({ kind: "mp4" })
  })

  test("came close without a whole moov: a still picture, or a movie that ends before its moov does", async () => {
    const picture = bytesOf(ftyp("avif"), box("meta", new Uint8Array(30)), MDAT)
    expect(await tellBy(boxes, picture)).toEqual(NO_MOVIE)
    expect(await tellBy(boxes, bytesOf(ftyp("isom"), MDAT, MOOV).subarray(0, 60))).toEqual(NO_MOVIE)
    expect(await tellBy(boxes, bytesOf(ftyp("isom"), MOOV).subarray(0, -1))).toEqual(NO_MOVIE)
    expect(await tellBy(boxes, bytesOf(ftyp("isom"), box("mdat", be(0, 4), "moov")))).toEqual(NO_MOVIE)
  })

  test("came close when only its first bytes are those of a moov", async () => {
    // What a comment of an SVG that starts with these letters looks like, read as a box.
    expect(await tellBy(boxes, bytesOf("<!--moov--><svg/>"))).toEqual(NO_MOVIE)
    expect(await tellBy(boxes, bytesOf(be(256, 4), "moov"))).toEqual(NO_MOVIE)
  })

  test("came close with a ftyp box too short to hold a brand", async () => {
    expect(await tellBy(boxes, bytesOf(box("ftyp"), MOOV))).toEqual(NO_BRAND)
    expect(await tellBy(boxes, bytesOf(box("ftyp", "isom"), MOOV))).toEqual(NO_BRAND)
  })

  test("is none when its first box is of no type such a file starts with", async () => {
    expect(await tellBy(boxes, bytesOf(box("abcd"), MOOV))).toBeUndefined()
    expect(await tellBy(boxes, bytesOf(box("FTYP", "isom"), MOOV))).toBeUndefined()
    expect(await tellBy(boxes, bytesOf(be(8, 4), "moo"))).toBeUndefined()
    expect(await tellBy(boxes, bytesOf())).toBeUndefined()
  })
})

describe("the top-level boxes of a file", () => {
  test("are each its type, where it starts, the bytes it says it takes and those of its header", async () => {
    const bytes = bytesOf(ftyp("isom"), MOOV, longBox("mdat", new Uint8Array(40)))
    expect(await walk(bytes)).toEqual({
      boxes: [
        { type: "ftyp", start: 0, length: 24, header: 8 },
        { type: "moov", start: 24, length: 36, header: 8 },
        { type: "mdat", start: 60, length: 56, header: 16 },
      ],
      ended: "end",
    })
  })

  test("end with a box that runs to the end of the file, by a length of 0", async () => {
    const bytes = bytesOf(MOOV, be(0, 4), "mdat", new Uint8Array(100))
    expect(await walk(bytes)).toEqual({
      boxes: [
        { type: "moov", start: 0, length: 36, header: 8 },
        { type: "mdat", start: 36, length: 108, header: 8, toEnd: true },
      ],
      ended: "end",
    })
  })

  test("end past the file's end when the last box says it takes more bytes than there are", async () => {
    const bytes = bytesOf(MOOV, MDAT).subarray(0, -10)
    const walked = await walk(bytes)
    expect(walked.ended).toBe("past_end")
    expect(walked.boxes[1]).toEqual({ type: "mdat", start: 36, length: 48, header: 8 })
  })

  test("end as broken where what follows is no box", async () => {
    for (const tail of [
      bytesOf(1, 2, 3),
      bytesOf(be(7, 4), "free"),
      bytesOf(be(1, 4), "mdat", be(15, 8)),
      bytesOf(be(1, 4), "mdat", 0, 0),
      bytesOf(be(1, 4), "mdat", 0xff, 0xff, be(0, 6)),
    ]) {
      expect(await walk(bytesOf(MOOV, tail))).toEqual({
        boxes: [{ type: "moov", start: 0, length: 36, header: 8 }],
        ended: "broken",
      })
    }
  })

  test("are walked no further than the limit, however many there are", async () => {
    const many = bytesOf(...Array.from({ length: 5 }, () => box("free")))
    expect((await walk(many, 3)).ended).toBe("limit")
    expect((await walk(many, 3)).boxes).toHaveLength(3)
    expect((await walk(many, 5)).ended).toBe("end")
    const frees = bytesOf(...Array.from({ length: MAX_BOXES }, () => box("free")), MOOV)
    expect(await tellBy(boxes, frees)).toEqual(NO_MOVIE)
    expect(await tellBy(boxes, frees.subarray(8))).toEqual({ kind: "quicktime" })
  })
})
