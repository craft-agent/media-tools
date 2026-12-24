import { describe, expect, test } from "bun:test"
import { bytesOf } from "../../file/file.testing"
import { PictureError } from "../../file/picture/error"
import { chunk, png } from "../pixels.testing"
import { chunksOf, fileOf } from "./chunks"

/** The chunks of a file to its end: of each, the type the walk tells and the bytes of its data. */
function read(file: Uint8Array): [string | undefined, number[]][] {
  const chunks: [string | undefined, number[]][] = []
  for (const walk = chunksOf(file); walk.next();) chunks.push([walk.type, [...file.subarray(walk.start, walk.end)]])
  return chunks
}

const END = chunk("IEND", new Uint8Array(0))

function wrongWith(file: Uint8Array): string {
  try {
    read(file)
  } catch (error) {
    if (error instanceof PictureError) return error.message
    throw error
  }
  throw new Error("The file was read.")
}

describe("the chunks of a PNG", () => {
  test("are each with its type and its data, up to the one the file ends with", () => {
    const file = png([chunk("tEXt", bytesOf("ab")), END, bytesOf("what follows")])
    expect(read(file)).toEqual([
      [undefined, [0x61, 0x62]],
      ["IEND", []],
    ])
  })

  test("are told by type where a read takes something from them, and by none where it does not", () => {
    const types = ["IHDR", "PLTE", "tRNS", "IDAT", "iDAT", "acTL", "IEND"]
    const file = png(types.map((type) => chunk(type, bytesOf(1))))
    expect(read(file).map(([type]) => type)).toEqual(["IHDR", "PLTE", "tRNS", "IDAT", undefined, undefined, "IEND"])
  })

  test("are walked one at a time, and the bytes of one the walk moved to are not read again", () => {
    const file = png([chunk("PLTE", bytesOf("ab")), chunk("IDAT", bytesOf("cd")), END])
    const types: (string | undefined)[] = []
    const walk = chunksOf(file)
    while (walk.next()) {
      types.push(walk.type)
      // What the file held up to the end of this chunk, its checksum too, is another's to write over.
      file.fill(0, 0, walk.end + 4)
    }
    expect(types).toEqual(["PLTE", "IDAT", "IEND"])
    expect(walk.next()).toBe(false)
  })

  test("are refused of a file with another start", () => {
    expect(wrongWith(bytesOf("not a PNG", END))).toBe("It does not start with the eight bytes a PNG starts with.")
  })

  test("are refused where the file ends inside one, which is named only by a type the reader knows", () => {
    const palette = png([chunk("PLTE", new Uint8Array(3))])
    const other = png([chunk("zzZz", new Uint8Array(3))])
    expect(wrongWith(palette.subarray(0, -1))).toBe("The file ends inside its PLTE chunk.")
    expect(wrongWith(other.subarray(0, -1))).toBe("The file ends inside one of its chunks.")
    expect(wrongWith(palette.subarray(0, 15))).toBe("The file ends inside one of its chunks.")
  })

  test("are refused where a chunk's bytes do not give its checksum", () => {
    const file = png([chunk("zzZz", bytesOf(1)), END])
    file[16] ^= 1
    expect(wrongWith(file)).toBe("The bytes of one of its chunks do not give the checksum the chunk ends with.")
  })

  test("are refused where the file ends before the chunk a PNG ends with", () => {
    expect(wrongWith(png([]))).toBe("The file ends before the chunk a PNG ends with.")
    expect(wrongWith(png([chunk("IDAT", bytesOf(1))]))).toBe("The file ends before the chunk a PNG ends with.")
  })
})

describe("a file of chunks", () => {
  test("is the eight bytes a PNG starts with and then each chunk, with its length and its checksum", () => {
    expect(fileOf([{ type: "IEND", data: new Uint8Array(0) }])).toEqual(
      bytesOf(0x89, "PNG\r\n", 0x1a, "\n", 0, 0, 0, 0, "IEND", 0xae, 0x42, 0x60, 0x82),
    )
  })

  test("is walked back to the types and the data of its chunks", () => {
    const file = fileOf([
      { type: "PLTE", data: bytesOf("abc") },
      { type: "IDAT", data: bytesOf("de") },
      { type: "IEND", data: new Uint8Array(0) },
    ])
    expect(read(file)).toEqual([
      ["PLTE", [0x61, 0x62, 0x63]],
      ["IDAT", [0x64, 0x65]],
      ["IEND", []],
    ])
  })

  test("holds a copy of a chunk's data", () => {
    const data = bytesOf(1, 2, 3)
    const file = fileOf([
      { type: "IDAT", data },
      { type: "IEND", data: new Uint8Array(0) },
    ])
    data.fill(9)
    expect(read(file)[0]).toEqual(["IDAT", [1, 2, 3]])
  })
})
