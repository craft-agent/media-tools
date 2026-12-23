import { describe, expect, test } from "bun:test"
import { ascii } from "../../file/bytes"
import { crc32 } from "./crc"

describe("the checksum of a chunk", () => {
  test("is the CRC-32 of its bytes", () => {
    expect(crc32(new Uint8Array(0))).toBe(0)
    expect(crc32(ascii("123456789"))).toBe(0xcbf43926)
    expect(crc32(ascii("IEND"))).toBe(0xae426082)
  })

  test("is taken of the part of the bytes that is named", () => {
    expect(crc32(ascii("xxIENDyy"), 2, 6)).toBe(0xae426082)
    expect(crc32(ascii("xxIEND"), 2)).toBe(0xae426082)
  })
})
