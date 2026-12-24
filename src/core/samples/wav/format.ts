import { holds, viewOf } from "../../file/bytes"
import type { SampleStore } from "../sound"
import { damagedWav } from "./read"

/**
 * What the `fmt ` chunk says. `validBits` and `mask` are there where the chunk is of the form that names its
 * channels.
 */
export type Format = {
  coding: number
  channels: number
  rate: number
  blockAlign: number
  bits: number
  validBits?: number
  mask?: number
}

/** The bytes of a `fmt ` chunk: the fewest it takes, and those of the form that names its channels. */
export const FORMAT_BYTES = 16
export const NAMED_FORMAT_BYTES = 40

/**
 * The bytes of the form that names its channels up to and with the length it gives of what follows them, and the
 * fewest that length is of this form.
 */
export const EXTENSION_START_BYTES = 18
export const MIN_EXTENSION_BYTES = 22

/** The numbers of the codings the package reads, and the tag of the form that names its channels. */
export const WHOLE = 1
export const FLOATING = 3
export const NAMED_FORM = 0xfffe

/** The bits a sample may take in a coding the package reads. */
const READ_BITS: Readonly<Partial<Record<number, ReadonlySet<number>>>> = {
  [WHOLE]: new Set([8, 16, 24, 32]),
  [FLOATING]: new Set([32, 64]),
}

/** The bytes of the identifier of a coding that follow its number, where the number is that of a tag. */
export const CODING_IDENTIFIER = [0, 0, 0, 0, 0x10, 0, 0x80, 0, 0, 0xaa, 0, 0x38, 0x9b, 0x71]

/** Refuses a `fmt ` chunk of the form that names its channels whose own length of that form is not true of it. */
function refuseExtension(length: number, size: number): void {
  if (length < MIN_EXTENSION_BYTES) {
    throw damagedWav(
      `The fmt chunk says it names its channels, and gives ${length} bytes to what takes ${MIN_EXTENSION_BYTES}.`,
    )
  }
  if (length > size - EXTENSION_START_BYTES) {
    throw damagedWav(
      `The fmt chunk gives ${length} bytes to what follows its first ${EXTENSION_START_BYTES}, and has ${size - EXTENSION_START_BYTES}.`,
    )
  }
}

/** What a `fmt ` chunk of `size` bytes says, from as many of its first bytes as are read. */
export function formatOf(bytes: Uint8Array, size: number): Format {
  if (size < FORMAT_BYTES) {
    throw damagedWav(`The fmt chunk has ${size} bytes, fewer than the ${FORMAT_BYTES} it takes.`)
  }
  const view = viewOf(bytes)
  const tag = view.getUint16(0, true)
  const channels = view.getUint16(2, true)
  const rate = view.getUint32(4, true)
  const blockAlign = view.getUint16(12, true)
  const bits = view.getUint16(14, true)
  if (tag === NAMED_FORM) {
    if (size < NAMED_FORMAT_BYTES) {
      throw damagedWav(
        `The fmt chunk says it names its channels and has ${size} bytes, fewer than the ${NAMED_FORMAT_BYTES} that takes.`,
      )
    }
    refuseExtension(view.getUint16(16, true), size)
  }
  if (channels === 0) throw damagedWav("The fmt chunk gives no channel.")
  if (rate === 0) throw damagedWav("The fmt chunk gives no sampling rate.")
  if (tag !== NAMED_FORM) return { coding: tag, channels, rate, blockAlign, bits }
  const coding = holds(bytes, CODING_IDENTIFIER, 26) ? view.getUint16(24, true) : NAMED_FORM
  const validBits = view.getUint16(18, true)
  const mask = view.getUint32(20, true)
  return { coding, channels, rate, blockAlign, bits, validBits, mask }
}

/** Whether the package reads the samples of this format itself. */
export function isRead({ coding, bits }: Format): boolean {
  return READ_BITS[coding]?.has(bits) ?? false
}

/** How the samples of a format the package reads are stored. A count of no valid bits is a header that gives none. */
export function storeOf({ coding, bits, validBits }: Format): SampleStore {
  return coding === FLOATING ? { numbers: "floating" } : { numbers: "whole", bits: validBits || bits }
}
