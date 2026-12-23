import { describe, expect, test } from "bun:test"
import { deflateSync, inflateSync } from "node:zlib"
import { isAbortError, isToolError, type ToolError } from "../errors"
import { be, bytesOf } from "../file/file.testing"
import { viewOf } from "../file/bytes"
import { sourceOfBytes, type ByteSource } from "../file/source"
import { chunk, expected, fixture, hexPixels, parts, png } from "./pixels.testing"
import { readPngPixels } from "./png"

/** What the message of a refused file starts with, before the sentence of what is wrong. */
const REFUSED = "The file starts as a PNG does and does not go on as one, so none of its pixels are read. "

const read = (bytes: Uint8Array) => readPngPixels(sourceOfBytes(bytes))

/** What a read threw, and `undefined` where it threw nothing. */
const thrownBy = (reading: Promise<unknown>): Promise<unknown> =>
  reading.then(
    () => undefined,
    (thrown: unknown) => thrown,
  )

/** The error a read that must be refused gave. */
async function refusalOf(reading: Promise<unknown>): Promise<ToolError> {
  const error = await thrownBy(reading)
  if (!isToolError(error)) throw new Error(`The reader gave no ToolError: ${String(error)}`)
  return error
}

/** That the pixels of a file are refused with this sentence of what is wrong. */
async function says(bytes: Uint8Array, sentence: string): Promise<void> {
  const error = await refusalOf(read(bytes))
  expect([error.code, error.message]).toEqual(["invalid_argument", REFUSED + sentence])
}

/** A fixture with every chunk of `type` replaced by the chunks `replace` gives for it. */
function rebuilt(name: string, type: string, replace: (data: Uint8Array) => Uint8Array[]): Uint8Array {
  return png(
    parts(fixture(name)).flatMap((part) => (part.type === type ? replace(part.data) : [chunk(part.type, part.data)])),
  )
}

/** A fixture whose picture data is changed as it is before it is compressed. */
function redeflated(change: (rows: Uint8Array) => Uint8Array): Uint8Array {
  return rebuilt("rgba8.png", "IDAT", (data) => [chunk("IDAT", deflateSync(change(inflateSync(data))))])
}

/** The data of a chunk of a file, as a view of it. */
const dataOf = (file: Uint8Array, type: string) => parts(file).find((part) => part.type === type)!.data

/** The bytes a row of `rgba8.png` takes, with the byte of its filter. */
const ROW = 37

/** The data of a chunk that holds none. */
const EMPTY = new Uint8Array(0)

describe("a PNG that does not fit itself", () => {
  test("is refused where the bytes of a chunk do not give its checksum", async () => {
    const data = fixture("rgba8.png")
    dataOf(data, "IDAT")[10] ^= 0xff
    await says(data, "The bytes of its IDAT chunk do not give the checksum the chunk ends with.")
    const text = fixture("rgba8-extras.png")
    dataOf(text, "tEXt")[0] ^= 0xff
    await says(text, "The bytes of one of its chunks do not give the checksum the chunk ends with.")
    // What follows the compressed stream in a chunk is held to the chunk's checksum as the stream is.
    const padded = rebuilt("rgba8.png", "IDAT", (data) => [chunk("IDAT", bytesOf(data, "and more"))])
    const after = dataOf(padded, "IDAT")
    after[after.length - 1] ^= 0xff
    await says(padded, "The bytes of its IDAT chunk do not give the checksum the chunk ends with.")
  })

  test("is refused where its picture data is no compressed stream, or ends before the stream does", async () => {
    const changed = rebuilt("rgba8.png", "IDAT", (data) => {
      const copy = data.slice()
      copy[Math.floor(copy.length / 2)] ^= 0xff
      return [chunk("IDAT", copy)]
    })
    await says(changed, "Its picture data is not the compressed stream a PNG holds.")
    const cut = rebuilt("rgba8.png", "IDAT", (data) => [chunk("IDAT", data.subarray(0, -20))])
    await says(cut, "Its picture data ends before its compressed stream does.")
    const hollow = rebuilt("rgba8.png", "IDAT", () => [chunk("IDAT", EMPTY), chunk("IDAT", EMPTY)])
    await says(hollow, "Its picture data ends before its compressed stream does.")
  })

  test("is refused where its picture data inflates to more or fewer bytes than its size takes", async () => {
    const more = redeflated((rows) => bytesOf(rows, rows.subarray(0, ROW)))
    await says(more, "Its picture data holds more bytes than its header's size takes.")
    const fewer = redeflated((rows) => rows.subarray(0, -ROW))
    await says(fewer, "Its picture data holds fewer bytes than its header's size takes.")
    await says(
      redeflated((rows) => bytesOf(rows, 0)),
      "Its picture data holds more bytes than its header's size takes.",
    )
    await says(
      redeflated((rows) => rows.subarray(0, -1)),
      "Its picture data holds fewer bytes than its header's size takes.",
    )
  })

  test("is refused where a row has a filter the format does not have", async () => {
    const filtered = redeflated((rows) => bytesOf(5, rows.subarray(1)))
    await says(filtered, "A row of its picture data has a filter no PNG has.")
  })

  test("is refused where its palette is missing, misshapen, twice there or too short for its pixels", async () => {
    const short = rebuilt("pal2.png", "PLTE", (data) => [chunk("PLTE", data.subarray(0, 9))])
    await says(short, "A pixel names a color past the end of its palette.")
    const none = rebuilt("pal2.png", "PLTE", () => [])
    await says(none, "It stores an index into a palette and holds no palette before its picture data.")
    const four = rebuilt("pal2.png", "PLTE", (data) => [chunk("PLTE", data.subarray(0, 4))])
    await says(four, "Its palette is not from 1 to 256 colors of three bytes each.")
    const twice = rebuilt("pal2.png", "PLTE", (data) => [chunk("PLTE", data), chunk("PLTE", data)])
    await says(twice, "It holds more than one palette.")
  })

  test("is refused where it holds two chunks of transparency that could count", async () => {
    const twice = rebuilt("gray8-trns.png", "tRNS", (data) => [chunk("tRNS", data), chunk("tRNS", data)])
    await says(twice, "It holds more than one transparency chunk before its picture data.")
    // One of a length its color does not have is one of the two all the same.
    const odd = rebuilt("rgb8-trns.png", "tRNS", (data) => [chunk("tRNS", new Uint8Array(3)), chunk("tRNS", data)])
    await says(odd, "It holds more than one transparency chunk before its picture data.")
  })

  test("is refused where its picture data is not in chunks that follow one another, or is not there", async () => {
    let met = false
    const parted = rebuilt("rgba8-split.png", "IDAT", (data) => {
      if (met) return [chunk("IDAT", data)]
      met = true
      return [chunk("IDAT", data), chunk("tEXt", bytesOf("a"))]
    })
    await says(parted, "Its picture data is not in chunks that follow one another.")
    await says(
      rebuilt("rgba8.png", "IDAT", () => []),
      "It holds no picture data.",
    )
  })

  test("is refused where the file ends before its last chunk, or inside one", async () => {
    const file = fixture("rgba8.png")
    const data = dataOf(file, "IDAT")
    const beforeEnd = png(
      parts(file)
        .slice(0, -1)
        .map((part) => chunk(part.type, part.data)),
    )
    await says(beforeEnd, "The file ends before the chunk a PNG ends with.")
    await says(file.subarray(0, data.byteOffset - file.byteOffset + 5), "The file ends inside its IDAT chunk.")
  })
})

describe("what a PNG holds that changes none of its pixels", () => {
  test.each([
    ["gray8.png", "tRNS", 3],
    ["rgba8.png", "tRNS", 6],
    ["rgb8.png", "PLTE", 4],
  ])("is no error: %s with a %s chunk of %i bytes added", async (name, type, length) => {
    const added = rebuilt(name, "IDAT", (data) => [chunk(type, new Uint8Array(length)), chunk("IDAT", data)])
    expect((await read(added)).data).toEqual(expected(name))
  })

  test("is no error: two chunks of transparency in a picture with a channel for it", async () => {
    const mark = chunk("tRNS", new Uint8Array(6))
    const added = rebuilt("rgba8.png", "IDAT", (data) => [mark, mark, chunk("IDAT", data)])
    expect((await read(added)).data).toEqual(expected("rgba8.png"))
  })

  test("is a chunk of transparency that stands before the palette", async () => {
    // The two fixtures hold the same indexes and the same palette, and one of them the transparency.
    const colors = dataOf(fixture("pal4-trns.png"), "PLTE")
    const before = rebuilt("pal4-trns.png", "PLTE", () => [])
    const moved = png(
      parts(before).flatMap((part) =>
        part.type === "tRNS" ? [chunk("tRNS", part.data), chunk("PLTE", colors)] : [chunk(part.type, part.data)],
      ),
    )
    expect((await read(moved)).data).toEqual(expected("pal4.png"))
  })

  test("is a palette in an RGB picture, whose transparent color counts all the same", async () => {
    const colors = chunk("PLTE", new Uint8Array(6))
    const suggested = rebuilt("rgb8-trns.png", "tRNS", (data) => [colors, chunk("tRNS", data)])
    expect((await read(suggested)).data).toEqual(expected("rgb8-trns.png"))
  })

  test("is a chunk of transparency longer than the palette", async () => {
    // The two fixtures hold the same indexes and the same palette, and one of them the transparency.
    const colors = dataOf(fixture("pal4-trns.png"), "PLTE").length / 3
    const long = rebuilt("pal4-trns.png", "tRNS", () => [chunk("tRNS", new Uint8Array(colors + 1))])
    expect((await read(long)).data).toEqual(expected("pal4.png"))
  })

  test("is picture data in many chunks behind a palette and its transparency", async () => {
    const parted = rebuilt("pal4-trns.png", "IDAT", (data) =>
      [...data].map((byte) => chunk("IDAT", Uint8Array.of(byte))),
    )
    expect((await read(parted)).data).toEqual(expected("pal4-trns.png"))
  })

  test("is picture data in very many chunks, most of them empty", async () => {
    const empties = new Array<Uint8Array>(2_000).fill(chunk("IDAT", EMPTY))
    const many = rebuilt("rgba8.png", "IDAT", (data) => [
      ...empties,
      ...[...data].map((byte) => chunk("IDAT", Uint8Array.of(byte))),
      ...empties,
    ])
    expect((await read(many)).data).toEqual(expected("rgba8.png"))
  })

  test("is what follows the compressed stream inside its picture data, and what follows its last chunk", async () => {
    const padded = rebuilt("rgba8.png", "IDAT", (data) => [chunk("IDAT", bytesOf(data, "and more"))])
    expect((await read(padded)).data).toEqual(expected("rgba8.png"))
    const longer = bytesOf(fixture("rgba8.png"), "and more")
    expect((await read(longer)).data).toEqual(expected("rgba8.png"))
  })
})

describe("a PNG larger than a read holds", () => {
  /** `rgba8.png` with a header that says another size. */
  const sized = (width: number, height: number) =>
    rebuilt("rgba8.png", "IHDR", (data) => {
      const header = data.slice()
      viewOf(header).setUint32(0, width)
      viewOf(header).setUint32(4, height)
      return [chunk("IHDR", header)]
    })

  test("is refused for a side or a count of pixels its header gives, before the file is read whole", async () => {
    const positions: number[] = []
    const watched = (bytes: Uint8Array): ByteSource => ({
      size: bytes.length,
      read: (position, length) => {
        positions.push(position)
        return sourceOfBytes(bytes).read(position, length)
      },
    })
    const side = await refusalOf(readPngPixels(watched(sized(32_768, 1))))
    expect(side.details).toEqual({ limit_side: 32_767 })
    const pixels = await refusalOf(readPngPixels(watched(sized(8_000, 6_001))))
    expect(pixels.details).toEqual({ limit_pixels: 48_000_000 })
    // The header is read from past the signature, and the whole file from its start.
    expect(positions).toHaveLength(2)
    expect(positions).not.toContain(0)
  })

  test("is refused for the bytes its file takes, before any are read", async () => {
    const source: ByteSource = {
      size: 268_435_457,
      read: () => {
        throw new Error("No byte of this file is read.")
      },
    }
    const error = await refusalOf(readPngPixels(source))
    expect(error.details).toEqual({ limit_bytes: 268_435_456 })
  })
})

describe("a read of a PNG's pixels that cannot go on", () => {
  test("reads nothing for a call that was cancelled", async () => {
    let reads = 0
    const source: ByteSource = {
      size: 100,
      read: async () => {
        reads++
        return new Uint8Array(0)
      },
    }
    const error = await thrownBy(readPngPixels(source, AbortSignal.abort()))
    expect(isAbortError(error)).toBe(true)
    expect(reads).toBe(0)
  })

  test("gives no pixels to a call that was cancelled while the last bytes were read", async () => {
    const whole = sourceOfBytes(fixture("rgba8.png"))
    const controller = new AbortController()
    const source: ByteSource = {
      size: whole.size,
      // The header is read from past the signature, and the whole file from its start, in one read.
      read: (position, length) => {
        if (position === 0) controller.abort()
        return whole.read(position, length)
      },
    }
    expect(isAbortError(await thrownBy(readPngPixels(source, controller.signal)))).toBe(true)
  })

  test("waits for nothing after its last look at its signal: cancelled before it, a call gives no pixels", async () => {
    const events: string[] = []
    const signal = new Proxy(new AbortController().signal, {
      get(target, key) {
        // A read that waited once more after a look would give its pixels later than two turns after it.
        if (key === "aborted") queueMicrotask(() => queueMicrotask(() => events.push("two turns after a look")))
        return Reflect.get(target, key, target)
      },
    })
    await readPngPixels(sourceOfBytes(fixture("rgba8.png")), signal).then(() => events.push("the pixels"))
    expect(events.slice(-2)).toEqual(["the pixels", "two turns after a look"])
  })

  test("says that the file became shorter where a read gives fewer bytes than the file held", async () => {
    const whole = sourceOfBytes(fixture("rgba8.png"))
    const source: ByteSource = {
      size: whole.size,
      read: async (position, length) => {
        const bytes = await whole.read(position, length)
        return position === 0 ? bytes.subarray(0, -1) : bytes
      },
    }
    const error = await refusalOf(readPngPixels(source))
    expect(error.message).toBe(`${REFUSED}The file became shorter while it was read.`)
  })
})

describe("the pixels of a PNG that changed between two reads", () => {
  /** A gray picture of three rows, stored in one pass or in seven, whose file is as long whatever it says. */
  const column = (interlaced: boolean, width = 1) =>
    png([
      chunk("IHDR", bytesOf(be(width, 4), be(3, 4), 8, 0, 0, 0, interlaced ? 1 : 0)),
      chunk("IDAT", deflateSync(Uint8Array.of(0, 0x11, 0, 0x22, 0, 0x33))),
      chunk("IEND", EMPTY),
    ])

  /** A source that gives the bytes of one file to its first read, and of another to those after. */
  function changing(first: Uint8Array, then: Uint8Array): ByteSource {
    let reads = 0
    return { size: first.length, read: (at, length) => sourceOfBytes(reads++ === 0 ? first : then).read(at, length) }
  }

  test("are those of the file that was read whole, by the header it had then", async () => {
    const pixels = await readPngPixels(changing(column(false), column(true)))
    // In seven passes, a column of three rows is stored as its first, its third and its second.
    expect(hexPixels(pixels.data)).toEqual(["111111ff", "333333ff", "222222ff"])
    expect(pixels.stored.interlaced).toBe(true)
  })

  test("are refused where the header it had then does not give its checksum", async () => {
    const damaged = column(false)
    dataOf(damaged, "IHDR")[12] = 1
    const error = await refusalOf(readPngPixels(changing(column(false), damaged)))
    expect(error.message).toBe(`${REFUSED}The bytes of its IHDR chunk do not give the checksum the chunk ends with.`)
  })

  test("are refused where the header it had then gives a picture larger than a read holds", async () => {
    const error = await refusalOf(readPngPixels(changing(column(false), column(false, 32_768))))
    expect(error.details).toEqual({ limit_side: 32_767 })
  })
})
