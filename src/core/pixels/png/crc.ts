import { BITS_PER_BYTE, BYTE_MASK } from "./passes"

/** The polynomial of the CRC-32 a PNG uses, with its bits reversed. */
const POLYNOMIAL = 0xedb88320

/** The 32 bits set that the checksum starts from and is inverted by. */
const ALL_ONES = 0xffffffff

/** The values a byte can have. */
const BYTE_VALUES = 256

/** What each value of a byte does to the checksum. */
const TABLE = Uint32Array.from({ length: BYTE_VALUES }, (_, byte) => {
  let value = byte
  for (let bit = 0; bit < BITS_PER_BYTE; bit++) value = value & 1 ? POLYNOMIAL ^ (value >>> 1) : value >>> 1
  return value >>> 0
})

/** The CRC-32 a PNG chunk ends with, of the bytes from `from` up to `to`. */
export function crc32(bytes: Uint8Array, from = 0, to = bytes.length): number {
  let value = ALL_ONES
  for (let index = from; index < to; index++) {
    value = TABLE[(value ^ bytes[index]) & BYTE_MASK] ^ (value >>> BITS_PER_BYTE)
  }
  return (value ^ ALL_ONES) >>> 0
}
