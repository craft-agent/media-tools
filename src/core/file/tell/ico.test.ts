import { describe, expect, test } from "bun:test"
import { bytesOf, le, tellBy } from "../file.testing"
import { sourceOfBytes } from "../source"
import { ico, readIcoDirectory } from "./ico"

type Image = { width: number; height: number; bits: number; bytes: number; offset: number }

/** The entry of one image of a directory. */
const entry = ({ width, height, bits, bytes, offset }: Image) =>
  bytesOf(width % 256, height % 256, 0, 0, le(1, 2), le(bits, 2), le(bytes, 4), le(offset, 4))

/** An ICO of these images, each at the offset its entry gives; `type` 2 makes it a cursor file. */
function icoOf(images: readonly Image[], type = 1, count = images.length): Uint8Array {
  const start = bytesOf(le(0, 2), le(type, 2), le(count, 2), ...images.map(entry))
  const end = Math.max(start.length, ...images.map(({ offset, bytes }) => offset + bytes))
  return bytesOf(start, new Uint8Array(end - start.length))
}

const SMALL = { width: 16, height: 16, bits: 32, bytes: 100, offset: 38 }
const LARGE = { width: 256, height: 256, bits: 0, bytes: 500, offset: 138 }

const directory = (bytes: Uint8Array) => readIcoDirectory(bytes, sourceOfBytes(bytes))

describe("an ICO", () => {
  test("is told by a directory that fits its file", async () => {
    expect(await tellBy(ico, icoOf([{ ...SMALL, offset: 22 }]))).toEqual({ kind: "ico" })
    expect(await tellBy(ico, icoOf([SMALL, LARGE]))).toEqual({ kind: "ico" })
  })

  test("is not told by a cursor file, whose type is 2", async () => {
    expect(await tellBy(ico, icoOf([SMALL, LARGE], 2))).toBeUndefined()
  })

  test("is not told when its directory counts no image, or more than the file holds entries for", async () => {
    expect(await tellBy(ico, icoOf([], 1, 0))).toBeUndefined()
    expect(await tellBy(ico, icoOf([SMALL, LARGE], 1, 3))).toBeUndefined()
    expect(await tellBy(ico, bytesOf(le(0, 2), le(1, 2), le(65_535, 2), new Uint8Array(4000)))).toBeUndefined()
  })

  test("is not told when an image lies outside the file, or inside the directory, or is empty", async () => {
    const whole = icoOf([SMALL, LARGE])
    expect(await tellBy(ico, whole.subarray(0, -1))).toBeUndefined()
    expect(await tellBy(ico, icoOf([SMALL, { ...LARGE, offset: 37 }]))).toBeUndefined()
    expect(await tellBy(ico, icoOf([SMALL, { ...LARGE, bytes: 0 }]))).toBeUndefined()
  })

  test("is not told by its first four bytes alone, or by fewer than a directory starts with", async () => {
    expect(await tellBy(ico, bytesOf(0, 0, 1, 0))).toBeUndefined()
    expect(await tellBy(ico, bytesOf(0, 0, 1, 0, 0xba, 0x44, new Uint8Array(200)))).toBeUndefined()
    expect(await tellBy(ico, bytesOf())).toBeUndefined()
  })

  test("is told when its directory reaches past the head a rule is handed", async () => {
    const many = Array.from({ length: 40 }, (_, index) => ({ ...SMALL, offset: 6 + 40 * 16 + index * 100 }))
    expect(await tellBy(ico, icoOf(many), 64)).toEqual({ kind: "ico" })
  })
})

describe("the directory of an ICO", () => {
  test("gives each image's sides, its bits and where its bytes lie, a side of 0 standing for 256", async () => {
    expect(await directory(icoOf([SMALL, LARGE]))).toEqual([SMALL, LARGE])
  })
})
