/** The bytes of `text`, which holds ASCII alone. */
export function ascii(text: string): Uint8Array {
  return Uint8Array.from(text, (letter) => letter.charCodeAt(0))
}

/** The text of `length` bytes from `offset` on, one character for each byte, whatever the bytes are. */
export function latin1(bytes: Uint8Array, offset: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + length))
}

/** Whether the bytes hold `expected` from `offset` on. */
export function holds(bytes: Uint8Array, expected: ArrayLike<number>, offset = 0): boolean {
  if (bytes.length < offset + expected.length) return false
  for (let index = 0; index < expected.length; index++) {
    if (bytes[offset + index] !== expected[index]) return false
  }
  return true
}

/** A view over the bytes, for the reads of more than one byte. It throws on a read past their end. */
export function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

/** The bytes of two to the power of 32, which a 64-bit number's upper half counts. */
const UPPER_HALF = 4_294_967_296

/**
 * The 64-bit big-endian number at `offset`, or undefined when it is past what a number holds exactly. No file is
 * that long, so a length that large is no length of anything in one.
 */
export function uint64be(view: DataView, offset: number): number | undefined {
  const value = view.getUint32(offset) * UPPER_HALF + view.getUint32(offset + 4)
  return Number.isSafeInteger(value) ? value : undefined
}

/** The 64-bit little-endian number at `offset`, as a RIFF file keeps one, or undefined when it is past the same. */
export function uint64le(view: DataView, offset: number): number | undefined {
  const value = view.getUint32(offset + 4, true) * UPPER_HALF + view.getUint32(offset, true)
  return Number.isSafeInteger(value) ? value : undefined
}
