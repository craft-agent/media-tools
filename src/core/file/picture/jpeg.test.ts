import { describe, expect, test } from "bun:test"
import { be, bytesOf, fixture, le } from "../file.testing"
import { sourceOfBytes } from "../source"
import { readJpeg } from "./jpeg"
import { unfitOf } from "./picture.testing"

const read = (bytes: Uint8Array) => readJpeg(sourceOfBytes(bytes))

const START = [0xff, 0xd8]

/** A segment: its marker, its length in two bytes, which counts itself, and what it holds. */
const segment = (code: number, ...held: readonly (number | string | ArrayLike<number>)[]) => {
  const payload = bytesOf(...held)
  return bytesOf(0xff, code, be(payload.length + 2, 2), payload)
}

/** A frame header of `width` by `height` with the sampling factors given, one pair for each component. */
const frame = (code: number, width: number, height: number, sampling: readonly [number, number][], bits = 8) =>
  segment(
    code,
    bits,
    be(height, 2),
    be(width, 2),
    sampling.length,
    ...sampling.map(([across, down], index) => [index + 1, (across << 4) | down, 0]),
  )

const COLOR: [number, number][] = [
  [2, 2],
  [1, 1],
  [1, 1],
]
const QUANTIZATION = segment(0xdb, new Uint8Array(65))

/** A segment of Exif data whose directory holds the orientation alone, in either byte order. */
function exif(orientation: number, little = true): Uint8Array {
  const number = (value: number, count: number) => (little ? le(value, count) : be(value, count))
  const entry = [number(0x0112, 2), number(3, 2), number(1, 4), number(orientation, 2), 0, 0]
  const block = bytesOf(little ? "II" : "MM", number(42, 2), number(8, 4), number(1, 2), ...entry, number(0, 4))
  return segment(0xe1, "Exif", 0, 0, block)
}

const AS_STORED = { orientation: { mirror: false, turn: 0 }, shown: { width: 20, height: 12 } } as const

describe("what a JPEG's frame header says", () => {
  test("is its size, its bits, its components and their sampling", async () => {
    expect(await read(fixture("still.jpg"))).toEqual({
      width: 20,
      height: 12,
      bits: 8,
      components: 3,
      process: "baseline",
      sampling: ["2x2", "1x1", "1x1"],
      transparency: "none",
      frames: 1,
      ...AS_STORED,
    })
    expect(await read(fixture("still-444.jpg"))).toMatchObject({ sampling: ["1x2", "1x2", "1x2"] })
  })

  test("is how the picture is coded, by the marker of the header", async () => {
    for (const [code, process] of [
      [0xc0, "baseline"],
      [0xc1, "extended"],
      [0xc2, "progressive"],
      [0xc3, "lossless"],
      [0xc9, "other"],
      [0xcf, "other"],
    ] as const) {
      expect(await read(bytesOf(START, frame(code, 20, 12, COLOR)))).toMatchObject({ process })
    }
  })

  test("is one component for a gray picture, and the bits a sample has", async () => {
    const gray = bytesOf(START, QUANTIZATION, frame(0xc1, 300, 200, [[1, 1]], 12))
    expect(await read(gray)).toMatchObject({ width: 300, height: 200, bits: 12, components: 1, sampling: ["1x1"] })
  })

  test("is found after the segments before it, whatever they are", async () => {
    const tables = segment(0xc4, new Uint8Array(30))
    const bytes = bytesOf(START, segment(0xe0, "JFIF", 0), segment(0xfe, "a comment"), QUANTIZATION, tables, 0xff, 0xff)
    expect(await read(bytesOf(bytes, frame(0xc0, 20, 12, COLOR).subarray(1)))).toMatchObject({ width: 20, height: 12 })
    expect(await read(bytesOf(START, 0xff, 0x01, 0xff, 0xd0, frame(0xc0, 20, 12, COLOR)))).toMatchObject({ width: 20 })
  })

  test("is found past the first bytes of a file, after a segment as long as one can be", async () => {
    const long = segment(0xe2, new Uint8Array(65_533))
    expect(await read(bytesOf(START, long, long, frame(0xc2, 20, 12, COLOR)))).toMatchObject({ process: "progressive" })
  })
})

describe("the orientation of a JPEG", () => {
  test("is each of the eight its Exif data can give, with the size it is shown at", async () => {
    const stored = frame(0xc0, 20, 12, COLOR)
    const upright = { width: 20, height: 12 }
    const sideways = { width: 12, height: 20 }
    for (const [orientation, mirror, turn, shown] of [
      [1, false, 0, upright],
      [2, true, 0, upright],
      [3, false, 180, upright],
      [4, true, 180, upright],
      [5, true, 270, sideways],
      [6, false, 90, sideways],
      [7, true, 90, sideways],
      [8, false, 270, sideways],
    ] as const) {
      for (const little of [true, false]) {
        const header = await read(bytesOf(START, exif(orientation, little), stored))
        expect([orientation, header.orientation, header.shown]).toEqual([orientation, { mirror, turn }, shown])
        expect([header.width, header.height]).toEqual([20, 12])
      }
    }
  })

  test("is as stored where the file gives none, or gives one that is none of the eight", async () => {
    const stored = frame(0xc0, 20, 12, COLOR)
    expect(await read(bytesOf(START, stored))).toMatchObject(AS_STORED)
    expect(await read(bytesOf(START, exif(0), stored))).toMatchObject(AS_STORED)
    expect(await read(bytesOf(START, exif(9), stored))).toMatchObject(AS_STORED)
  })

  test("is taken from the first segment of Exif data, past a segment of the same marker that holds none", async () => {
    const other = segment(0xe1, "http://ns.adobe.com/xap/1.0/", 0, "<x/>")
    const stored = frame(0xc0, 20, 12, COLOR)
    expect(await read(bytesOf(START, other, exif(6), stored))).toMatchObject({
      orientation: { mirror: false, turn: 90 },
    })
    expect(await read(bytesOf(START, exif(6), exif(3), stored))).toMatchObject({
      orientation: { mirror: false, turn: 90 },
    })
  })

  test("is found where the Exif data says its directory starts, not where one usually does", async () => {
    const stored = frame(0xc0, 20, 12, COLOR)
    // The directory stands 16 bytes into the block, after eight bytes that are no part of it.
    const entry = [le(0x0112, 2), le(3, 2), le(1, 4), le(6, 2), 0, 0]
    const block = bytesOf("II", le(42, 2), le(16, 4), le(0, 2), new Uint8Array(6), le(1, 2), ...entry, le(0, 4))
    const moved = segment(0xe1, "Exif", 0, 0, block)
    expect(await read(bytesOf(START, moved, stored))).toMatchObject({
      orientation: { mirror: false, turn: 90 },
      shown: { width: 12, height: 20 },
    })
  })

  test("is as stored where the Exif data does not hold together", async () => {
    const stored = frame(0xc0, 20, 12, COLOR)
    const whole = exif(6)
    const payload = whole.subarray(4)
    for (const broken of [
      segment(0xe1, payload.subarray(0, 12)),
      segment(0xe1, payload.subarray(0, 20)),
      segment(0xe1, "Exif", 0, 0, "XX", le(42, 2), le(8, 4), le(0, 2)),
      segment(0xe1, "Exif", 0, 0, "II", le(43, 2), le(8, 4), le(0, 2)),
      segment(0xe1, "Exif", 0, 0, "II", le(42, 2), le(4000, 4), le(0, 2)),
      segment(0xe1, "Exif", 0, 0, "II", le(42, 2), le(8, 4), le(1, 2), le(0x0112, 2), le(4, 2), le(1, 4), le(6, 4)),
    ]) {
      expect(await read(bytesOf(START, broken, stored))).toMatchObject(AS_STORED)
    }
  })
})

describe("a JPEG whose header does not fit its file", () => {
  const stored = frame(0xc0, 20, 12, COLOR)

  test("says that the file ends before its frame header", async () => {
    const ends = "The file ends inside the segments before its frame header."
    expect(await unfitOf(read(bytesOf(START)))).toBe(ends)
    expect(await unfitOf(read(bytesOf(START, QUANTIZATION)))).toBe(ends)
    expect(await unfitOf(read(bytesOf(START, stored.subarray(0, -1))))).toBe(ends)
    expect(await unfitOf(read(bytesOf(START, 0xff, 0xff, 0xff)))).toBe(ends)
    expect(await unfitOf(read(bytesOf(START, QUANTIZATION, 0xff, 0xd9)))).toBe("It ends before its frame header.")
  })

  test("says that its picture data comes first, or that what stands there is no segment", async () => {
    expect(await unfitOf(read(bytesOf(START, QUANTIZATION, segment(0xda, 1, 2, 3))))).toBe(
      "Its picture data starts before a frame header.",
    )
    expect(await unfitOf(read(bytesOf(START, QUANTIZATION, 0x12, 0x34)))).toBe(
      "What stands before its frame header is no segment of a JPEG.",
    )
    expect(await unfitOf(read(bytesOf(START, 0xff, 0xdb, 0, 1)))).toBe(
      "A segment before its frame header gives a length no segment has.",
    )
  })

  test("says what its frame header has wrong", async () => {
    const short = "Its frame header is shorter than the components it counts, or counts none."
    expect(await unfitOf(read(bytesOf(START, segment(0xc0, 8, be(12, 2), be(20, 2), 3, 1, 0x22, 0))))).toBe(short)
    expect(await unfitOf(read(bytesOf(START, segment(0xc0, 8, be(12, 2), be(20, 2), 0))))).toBe(short)
    expect(await unfitOf(read(bytesOf(START, segment(0xc0, 8))))).toBe(short)
    expect(await unfitOf(read(bytesOf(START, frame(0xc0, 0, 12, COLOR))))).toBe(
      "Its frame header gives a width of no pixels.",
    )
    expect(await unfitOf(read(bytesOf(START, frame(0xc0, 20, 0, COLOR))))).toBe(
      "Its frame header leaves its height to a marker after the picture data.",
    )
    expect(await unfitOf(read(bytesOf(START, frame(0xc0, 20, 12, COLOR, 0))))).toBe(
      "Its frame header gives samples of no bits.",
    )
  })
})
