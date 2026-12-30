import { describe, expect, test } from "bun:test"
import { crc32, deflateSync, inflateSync } from "node:zlib"
import { isAbortError } from "../errors"
import { be, bytesOf } from "../file/file.testing"
import { sourceOfBytes } from "../file/source"
import { PNG_SIGNATURE } from "../file/tell/signatures"
import { failure } from "../output/output.testing"
import { fixturePicture, FIXTURES, hexPixels, parts, pictureOf } from "./pixels.testing"
import { readPngPixels } from "./png"
import type { Compress } from "./png/compress"
import { secondReading, withoutAlpha } from "./png/filter.testing"
import { BITS_PER_BYTE, BYTE_MASK } from "./png/passes"
import { OPAQUE, RGBA_BYTES, type Rgba } from "./rgba"
import { writePng } from "./write"

/** How a PNG of these pixels stores them, by the count of their colors. */
function storedOf(data: Uint8Array) {
  const colors = new Set(hexPixels(data))
  const opaque = [...colors].every((color) => color.endsWith("ff"))
  if (colors.size > 256) return { bits: 8, color: opaque ? "rgb" : "rgba", interlaced: false }
  const bits = colors.size <= 2 ? 1 : colors.size <= 4 ? 2 : colors.size <= 16 ? 4 : 8
  return { bits, color: "palette", interlaced: false }
}

/** A picture whose every pixel has a color of its own, of up to 65,536 pixels, with the alpha `alphaOf` gives. */
function manyColors(width: number, height: number, alphaOf = (_x: number, _y: number) => OPAQUE): Rgba {
  const data = new Uint8Array(width * height * RGBA_BYTES)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const number = y * width + x
      data.set([number & BYTE_MASK, number >> BITS_PER_BYTE, (x * y) & BYTE_MASK, alphaOf(x, y)], number * RGBA_BYTES)
    }
  }
  return { width, height, data }
}

/** The compressed rows of a picture, as its own write hands them on. */
async function compressedOf(picture: Rgba): Promise<Uint8Array> {
  let kept = new Uint8Array(0)
  await writePng(picture, undefined, async (rows) => (kept = deflateSync(rows)))
  return kept
}

/** The pixels read back from a written file. */
const readBack = (bytes: Uint8Array) => readPngPixels(sourceOfBytes(bytes))

describe("a PNG the package writes", () => {
  test.each(FIXTURES)("reads back to the pixels of %s, stored by the colors it holds", async (name) => {
    const picture = fixturePicture(name)
    const written = await writePng(picture)
    const read = await readBack(written.bytes)
    expect([read.width, read.height]).toEqual([picture.width, picture.height])
    expect(read.data).toEqual(picture.data)
    expect(written.pixels.data).toEqual(picture.data)
    expect(written.pixels.stored).toEqual(storedOf(picture.data) as typeof written.pixels.stored)
  })

  test("holds the header, the palette, its transparency, one run of data and the end, and no other chunk", async () => {
    const [red, blue, half] = ["ff0000ff", "0000ffff", "00ff0080"]
    const { bytes } = await writePng(pictureOf(2, [red, blue, half, red]))
    const summed = (type: string, data: Uint8Array) =>
      bytesOf(be(data.length, 4), type, data, be(crc32(bytesOf(type, data)), 4))
    const data = parts(bytes)[3].data
    expect(bytes).toEqual(
      bytesOf(
        PNG_SIGNATURE,
        summed("IHDR", bytesOf(0, 0, 0, 2, 0, 0, 0, 2, 2, 3, 0, 0, 0)),
        summed("PLTE", bytesOf(0, 0xff, 0, 0xff, 0, 0, 0, 0, 0xff)),
        summed("tRNS", bytesOf(0x80)),
        summed("IDAT", data),
        summed("IEND", new Uint8Array(0)),
      ),
    )
    expect([...inflateSync(data)]).toEqual([0, 0x60, 0, 0x10])
  })

  test("holds no transparency beside a palette whose every color is opaque", async () => {
    const { bytes } = await writePng(pictureOf(2, ["ff0000ff", "0000ffff"]))
    expect(parts(bytes).map((chunk) => chunk.type)).toEqual(["IHDR", "PLTE", "IDAT", "IEND"])
  })

  test.each([
    ["rgb", "every pixel is opaque", manyColors(20, 20), 3, withoutAlpha, 2],
    ["rgba", "pixels are not opaque", manyColors(20, 20, (x, y) => 255 - x * y), 4, (data: Uint8Array) => data, 6],
  ] as const)(
    "is %s, with each row filtered, where its colors are many and %s",
    async (color, _, picture, step, of, type) => {
      const { bytes, pixels } = await writePng(picture)
      expect(pixels.stored).toEqual({ bits: 8, color, interlaced: false })
      expect(parts(bytes).map((chunk) => chunk.type)).toEqual(["IHDR", "IDAT", "IEND"])
      expect([...parts(bytes)[0].data]).toEqual([0, 0, 0, 20, 0, 0, 0, 20, 8, type, 0, 0, 0])
      const rows = secondReading(of(picture.data), picture.height, picture.width * step, step)
      expect([...inflateSync(parts(bytes)[1].data)]).toEqual([...rows])
      expect((await readBack(bytes)).data).toEqual(picture.data)
    },
  )

  test.each([
    [1, 1],
    [1, 300],
    [300, 1],
  ])("reads back where it is %i by %i", async (width, height) => {
    for (const picture of [manyColors(width, height), manyColors(width, height, () => 128)]) {
      const read = await readBack((await writePng(picture)).bytes)
      expect([read.width, read.height]).toEqual([width, height])
      expect(read.data).toEqual(picture.data)
    }
  })

  test.each([
    ["a palette", manyColors(4, 4)],
    ["RGB", manyColors(20, 20)],
    ["RGBA", manyColors(20, 20, () => 128)],
  ])("is of the pixels of a run of bytes inside a longer one, written as %s", async (_, { width, height, data }) => {
    const longer = new Uint8Array(data.length + 7).fill(0x5a)
    longer.set(data, 3)
    const written = await writePng({ width, height, data: longer.subarray(3, 3 + data.length) })
    expect(written.pixels.data).toEqual(data)
  })

  test("is the same bytes each time it is written", async () => {
    const picture = manyColors(30, 30, (x) => x * 8)
    expect((await writePng(picture)).bytes).toEqual((await writePng(picture)).bytes)
  })
})

describe("a PNG that is not written", () => {
  test.each([
    ["no width", 0, 1, 0],
    ["no height", 1, 0, 0],
    ["a side that is not whole", 1.5, 2, 12],
    ["a side under nothing", -1, -1, 4],
    ["a side longer than an image may have", 32_768, 1, 32_768 * 4],
    ["more pixels than an image may have", 8000, 6001, 8000 * 6001 * 4],
    ["fewer bytes than its pixels take", 2, 2, 15],
    ["more bytes than its pixels take", 2, 2, 17],
  ])("is of a picture with %s", async (_, width, height, length) => {
    const error = await failure(writePng({ width, height, data: new Uint8Array(length) }))
    expect(error).toMatchObject({ name: "ToolError", code: "internal_error" })
  })

  test("is of a call that was cancelled before it", async () => {
    let compressed = false
    const compress: Compress = async (rows) => {
      compressed = true
      return deflateSync(rows)
    }
    const error = await failure(writePng(manyColors(2, 2), AbortSignal.abort(), compress))
    expect(isAbortError(error)).toBe(true)
    expect(compressed).toBe(false)
  })

  test.each([
    ["gave its stream all the same", (rows: Uint8Array) => deflateSync(rows)],
    [
      "failed for it",
      () => {
        throw new Error("The compressor was stopped.")
      },
    ],
  ])("is of a call that was cancelled while its rows were compressed, where the compressor %s", async (_, end) => {
    const controller = new AbortController()
    const compress: Compress = async (rows) => {
      controller.abort()
      return end(rows)
    }
    expect(isAbortError(await failure(writePng(manyColors(2, 2), controller.signal, compress)))).toBe(true)
  })

  const [a, b] = ["ff0000ff", "0000ffff"]
  test.each([
    ["a palette", pictureOf(2, [a, a, b, b]), pictureOf(2, [a, b, a, b])],
    ["many colors", manyColors(20, 20), manyColors(20, 20, () => 7)],
  ])("is of rows that are another picture's: %s", async (_, picture, other) => {
    const compressed = await compressedOf(other)
    const error = await failure(writePng(picture, undefined, async () => compressed))
    expect(error).toMatchObject({ code: "internal_error" })
  })

  test("is of rows that are no compressed stream, which is not the call's arguments at fault", async () => {
    const error = await failure(writePng(manyColors(2, 2), undefined, async () => bytesOf("no stream")))
    expect(error).toMatchObject({ code: "internal_error", cause: { code: "invalid_argument" } })
  })
})
