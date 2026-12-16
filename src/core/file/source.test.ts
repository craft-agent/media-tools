import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync, truncateSync, writeFileSync } from "node:fs"
import { open, type FileHandle } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { MAX_READ_BYTES, sourceOf, sourceOfBytes, type ByteSource } from "./source"

const LETTERS = "ABCDEFGHIJ"

let dir: string
let path: string
let handle: FileHandle

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "source-"))
  path = join(dir, "letters")
  writeFileSync(path, LETTERS)
  handle = await open(path, "r")
})

afterEach(async () => {
  await handle.close()
  rmSync(dir, { recursive: true, force: true })
})

const text = async (source: ByteSource, position: number, length: number) =>
  Buffer.from(await source.read(position, length)).toString()

/** The two sources of the same ten letters: an open file, and bytes in memory. */
const sources = (): [string, ByteSource][] => [
  ["an open file", sourceOf({ handle, size: LETTERS.length })],
  ["bytes in memory", sourceOfBytes(Buffer.from(LETTERS))],
]

describe("the bytes of a file, read by position", () => {
  test("are those at the position, as many as were asked for", async () => {
    for (const [, source] of sources()) {
      expect(source.size).toBe(10)
      expect(await text(source, 0, 3)).toBe("ABC")
      expect(await text(source, 4, 4)).toBe("EFGH")
      expect(await text(source, 9, 1)).toBe("J")
      expect(await text(source, 3, 0)).toBe("")
    }
  })

  test("stop at the end of the file, and are none from there on", async () => {
    for (const [, source] of sources()) {
      expect(await text(source, 7, 100)).toBe("HIJ")
      expect(await text(source, 10, 4)).toBe("")
      expect(await text(source, 5000, 4)).toBe("")
    }
  })

  test("leave the position of the open file where it was", async () => {
    const source = sourceOf({ handle, size: LETTERS.length })
    await text(source, 6, 2)
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(3), 0, 3, null)
    expect(buffer.subarray(0, bytesRead).toString()).toBe("ABC")
  })

  test("are read as far as the file was long when it was opened", async () => {
    const source = sourceOf({ handle, size: 4 })
    expect(await text(source, 0, 100)).toBe("ABCD")
    expect(await text(source, 4, 2)).toBe("")
  })

  test("are those that are left of a file that became shorter", async () => {
    const source = sourceOf({ handle, size: LETTERS.length })
    truncateSync(path, 6)
    expect(await text(source, 4, 6)).toBe("EF")
    expect(await text(source, 8, 2)).toBe("")
  })

  test("are refused in fixed words when the system refuses the read", async () => {
    const refusing = { read: () => Promise.reject(Object.assign(new Error("EIO: i/o error, read"), { code: "EIO" })) }
    const source = sourceOf({ handle: refusing as unknown as FileHandle, size: LETTERS.length })
    const error = await source.read(0, 4).catch((e: unknown) => e)
    expect(error).toMatchObject({ code: "not_found", message: "The file could not be read." })
  })

  test("are not read by a read no reader should make", async () => {
    for (const [, source] of sources()) {
      for (const [position, length] of [
        [-1, 1],
        [0, -1],
        [0.5, 1],
        [0, MAX_READ_BYTES + 1],
        [Number.NaN, 1],
      ] as const) {
        const error = await source.read(position, length).catch((e: unknown) => e)
        expect(error).toMatchObject({ code: "internal_error" })
      }
    }
  })
})
