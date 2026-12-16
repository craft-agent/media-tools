import { holds, latin1 } from "../bytes"
import type { Rule } from "./rule"

/** The identifier of the element every EBML file starts with: its header. */
const HEADER_ID = [0x1a, 0x45, 0xdf, 0xa3]

/** The identifier of the element of the header that names the document's type. */
const DOC_TYPE_ID = 0x4282

/** The most bytes an identifier takes, and the most a length does. */
const MAX_ID_BYTES = 4
const MAX_LENGTH_BYTES = 8

/** The bits of a byte. */
const BYTE_BITS = 8

/** A number of an EBML file, whose first byte says by its leading zeros how many bytes it takes. */
export type Coded = {
  /** The number; 0 for a length that is not known. */
  value: number
  /** How many bytes it takes. */
  bytes: number
  /** Whether it is a length of all ones, which stands for one that is not known. */
  unknown: boolean
}

/**
 * The coded number at `at`: an identifier keeps the bit that marks its length, a length does not. Undefined when
 * it does not lie within the bytes, takes more than `most` bytes, or is larger than a number holds exactly; and
 * for an identifier whose other bits are all ones or all zeros, which no element has.
 */
function coded(bytes: Uint8Array, at: number, most: number, identifier: boolean): Coded | undefined {
  const first = bytes[at]
  if (first === undefined || first === 0) return undefined
  // Math.clz32 counts the leading zeros of 32 bits, of which a byte is the last eight.
  const length = Math.clz32(first) - (32 - BYTE_BITS) + 1
  if (length > most || at + length > bytes.length) return undefined
  const mask = 0xff >> length
  let value = identifier ? first : first & mask
  let ones = (first & mask) === mask
  let zeros = (first & mask) === 0
  for (let index = 1; index < length; index++) {
    const byte = bytes[at + index]!
    value = value * 256 + byte
    ones &&= byte === 0xff
    zeros &&= byte === 0
  }
  if (identifier && (ones || zeros)) return undefined
  // A length of all ones is told before its number is looked at: in eight bytes that is more than a number holds.
  if (!identifier && ones) return { value: 0, bytes: length, unknown: true }
  return Number.isSafeInteger(value) ? { value, bytes: length, unknown: false } : undefined
}

/** The length an element gives at `at`, after its identifier; undefined when it does not lie within the bytes. */
export function readEbmlLength(bytes: Uint8Array, at: number): Coded | undefined {
  return coded(bytes, at, MAX_LENGTH_BYTES, false)
}

/** A header's document type as text, without the zero bytes that may pad it; undefined when it is no plain word. */
function wordOf(bytes: Uint8Array, start: number, end: number): string | undefined {
  let last = end
  while (last > start && bytes[last - 1] === 0) last--
  const word = latin1(bytes, start, last - start)
  return /^[\x21-\x7e]+$/.test(word) ? word : undefined
}

/** What the header of an EBML file says: the type of its document, and where the header ends. */
export type EbmlHeader = { docType: string | undefined; end: number }

/**
 * Reads the EBML header the bytes start with. Undefined when they start with none, or when the header does not
 * lie whole within them or breaks its own structure: an element that runs past it, an identifier no element has,
 * or a second document type.
 */
export function readEbmlHeader(head: Uint8Array): EbmlHeader | undefined {
  if (!holds(head, HEADER_ID)) return undefined
  const size = coded(head, HEADER_ID.length, MAX_LENGTH_BYTES, false)
  if (size === undefined || size.unknown) return undefined
  const start = HEADER_ID.length + size.bytes
  const end = start + size.value
  if (end > head.length) return undefined
  let docType: string | undefined
  let named = false
  for (let at = start; at < end;) {
    const id = coded(head, at, MAX_ID_BYTES, true)
    const length = id && coded(head, at + id.bytes, MAX_LENGTH_BYTES, false)
    if (id === undefined || length === undefined || length.unknown) return undefined
    const from = at + id.bytes + length.bytes
    const to = from + length.value
    if (to > end || (id.value === DOC_TYPE_ID && named)) return undefined
    if (id.value === DOC_TYPE_ID) {
      named = true
      docType = wordOf(head, from, to)
    }
    at = to
  }
  return { docType, end }
}

/** Why an EBML file is neither kind, each as a sentence that holds no byte of it. */
const NOT_WHOLE =
  "It starts as an EBML file does, with a header that is not whole within the bytes a kind is told from."
const OTHER_TYPE = "It starts as an EBML file does, with a header that names neither Matroska nor WebM."

/**
 * An EBML file is a Matroska or a WebM by the document type its header names. One whose header names another
 * type came close, and so did one whose header is not read: it does not hold together, or does not end within
 * the head a rule is handed.
 */
export const ebml: Rule = (head) => {
  if (!holds(head, HEADER_ID)) return undefined
  const header = readEbmlHeader(head)
  if (header === undefined) return { almost: NOT_WHOLE }
  if (header.docType === "matroska" || header.docType === "webm") return { kind: header.docType }
  return { almost: OTHER_TYPE }
}
