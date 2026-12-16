import { describe, expect, test } from "bun:test"
import { bytesOf, tellBy } from "../file.testing"
import { ebml, readEbmlHeader, readEbmlLength } from "./ebml"

const HEADER_ID = [0x1a, 0x45, 0xdf, 0xa3]

/** An element: its identifier, its length in one byte, and its bytes. */
const element = (id: readonly number[], data: Uint8Array) => bytesOf(id, 0x80 | data.length, data)

/** The elements every header holds before its document type: the versions of EBML it was written by and reads. */
const VERSIONS = bytesOf(element([0x42, 0x86], bytesOf(1)), element([0x42, 0xf7], bytesOf(1)))

/** An EBML header that names the document type `docType`, followed by the start of a segment. */
function headerOf(docType: Uint8Array | string, sizeBytes?: readonly number[]): Uint8Array {
  const body = bytesOf(VERSIONS, element([0x42, 0x82], bytesOf(docType)), element([0x42, 0x87], bytesOf(4)))
  return bytesOf(HEADER_ID, sizeBytes ?? [0x80 | body.length], body, 0x18, 0x53, 0x80, 0x67)
}

const OTHER_TYPE = { almost: "It starts as an EBML file does, with a header that names neither Matroska nor WebM." }
const NOT_WHOLE = {
  almost: "It starts as an EBML file does, with a header that is not whole within the bytes a kind is told from.",
}

describe("an EBML file", () => {
  test("is a Matroska or a WebM by the document type its header names", async () => {
    expect(await tellBy(ebml, headerOf("matroska"))).toEqual({ kind: "matroska" })
    expect(await tellBy(ebml, headerOf("webm"))).toEqual({ kind: "webm" })
  })

  test("is told the same whatever number of bytes its header's length takes", async () => {
    const body = headerOf("webm").length - 9
    expect(await tellBy(ebml, headerOf("webm", [0x40, body]))).toEqual({ kind: "webm" })
    expect(await tellBy(ebml, headerOf("webm", [0x01, 0, 0, 0, 0, 0, 0, body]))).toEqual({ kind: "webm" })
  })

  test("is told by a document type that zero bytes pad", async () => {
    expect(await tellBy(ebml, headerOf(bytesOf("webm", 0, 0)))).toEqual({ kind: "webm" })
  })

  test("came close when its document type is another, or is none", async () => {
    expect(await tellBy(ebml, headerOf("matroska-v9"))).toEqual(OTHER_TYPE)
    expect(await tellBy(ebml, headerOf("WebM"))).toEqual(OTHER_TYPE)
    expect(await tellBy(ebml, bytesOf(HEADER_ID, 0x80 | VERSIONS.length, VERSIONS))).toEqual(OTHER_TYPE)
  })

  test("came close when its header does not hold together, and says that rather than a type", async () => {
    const whole = headerOf("matroska")
    // The header says it is longer than the bytes there are.
    expect(await tellBy(ebml, whole.subarray(0, 20))).toEqual(NOT_WHOLE)
    // An element says it is longer than the header.
    expect(await tellBy(ebml, bytesOf(HEADER_ID, 0x84, 0x42, 0x82, 0x88, "we"))).toEqual(NOT_WHOLE)
    // A length of all ones is one that is not known, in however many bytes.
    expect(await tellBy(ebml, bytesOf(HEADER_ID, 0xff, VERSIONS))).toEqual(NOT_WHOLE)
    expect(await tellBy(ebml, bytesOf(HEADER_ID, 0x01, new Uint8Array(7).fill(0xff), VERSIONS))).toEqual(NOT_WHOLE)
    expect(await tellBy(ebml, bytesOf(HEADER_ID))).toEqual(NOT_WHOLE)
  })

  test("came close when its header holds an identifier no element has, or names two types", async () => {
    const webm = element([0x42, 0x82], bytesOf("webm"))
    for (const id of [[0xff], [0x80], [0x7f, 0xff], [0x40, 0x00]]) {
      const body = bytesOf(element(id, bytesOf()), webm)
      expect(await tellBy(ebml, bytesOf(HEADER_ID, 0x80 | body.length, body))).toEqual(NOT_WHOLE)
    }
    const twice = bytesOf(webm, element([0x42, 0x82], bytesOf("matroska")))
    expect(await tellBy(ebml, bytesOf(HEADER_ID, 0x80 | twice.length, twice))).toEqual(NOT_WHOLE)
  })

  test("came close when its header does not end within the head a rule is handed", async () => {
    const body = bytesOf(element([0x42, 0x82], bytesOf("webm")), 0xec, 0x41, 0x00, new Uint8Array(256))
    const whole = bytesOf(HEADER_ID, 0x41, body.length - 256, body)
    expect(await tellBy(ebml, whole)).toEqual({ kind: "webm" })
    expect(await tellBy(ebml, whole, 64)).toEqual(NOT_WHOLE)
  })

  test("is none for bytes that start as no EBML file does", async () => {
    expect(await tellBy(ebml, bytesOf(0x1a, 0x45, 0xdf, 0xa4, 0x80))).toBeUndefined()
    expect(await tellBy(ebml, bytesOf("matroska"))).toBeUndefined()
    expect(await tellBy(ebml, bytesOf())).toBeUndefined()
  })
})

describe("the header of an EBML file", () => {
  test("says where it ends, which is where the document's body starts", () => {
    const bytes = headerOf("matroska")
    const header = readEbmlHeader(bytes)
    expect(header).toEqual({ docType: "matroska", end: bytes.length - 4 })
    expect([...bytes.subarray(header!.end)]).toEqual([0x18, 0x53, 0x80, 0x67])
  })

  test("names no document type that is no plain word", () => {
    expect(readEbmlHeader(headerOf(bytesOf("web", 0x01)))?.docType).toBeUndefined()
    expect(readEbmlHeader(headerOf(bytesOf(0, 0)))?.docType).toBeUndefined()
  })
})

describe("the length an element gives", () => {
  test("is its number and the bytes the number takes", () => {
    expect(readEbmlLength(bytesOf(0x81), 0)).toEqual({ value: 1, bytes: 1, unknown: false })
    expect(readEbmlLength(bytesOf(0xec, 0x40, 200), 1)).toEqual({ value: 200, bytes: 2, unknown: false })
    expect(readEbmlLength(bytesOf(0x01, 0, 0, 1, 0, 0, 0, 0), 0)).toEqual({
      value: 4_294_967_296,
      bytes: 8,
      unknown: false,
    })
  })

  test("is not known where it is all ones, in however many bytes", () => {
    expect(readEbmlLength(bytesOf(0xff), 0)).toEqual({ value: 0, bytes: 1, unknown: true })
    expect(readEbmlLength(bytesOf(0x7f, 0xff), 0)).toEqual({ value: 0, bytes: 2, unknown: true })
    expect(readEbmlLength(bytesOf(0x01, new Uint8Array(7).fill(0xff)), 0)).toEqual({
      value: 0,
      bytes: 8,
      unknown: true,
    })
  })

  test("is none where it does not lie within the bytes, or is more than a number holds", () => {
    expect(readEbmlLength(bytesOf(0x40), 0)).toBeUndefined()
    expect(readEbmlLength(bytesOf(0x81), 1)).toBeUndefined()
    expect(readEbmlLength(bytesOf(0x00, 0x81), 0)).toBeUndefined()
    expect(readEbmlLength(bytesOf(0x01, 0x7f, new Uint8Array(6).fill(0xff)), 0)).toBeUndefined()
  })
})
