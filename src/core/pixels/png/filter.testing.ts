import { RGBA_BYTES } from "../rgba"

/** The red, green and blue of each pixel of these RGBA pixels. */
export function withoutAlpha(data: Uint8Array): Uint8Array {
  return data.filter((_, index) => index % RGBA_BYTES !== RGBA_BYTES - 1)
}

/** Paeth's predictor as the PNG specification writes it. */
function paeth(a: number, b: number, c: number): number {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  return pb <= pc ? b : c
}

/** What each of the five filters takes from a byte, in the order of their numbers. */
const PREDICTORS: readonly ((a: number, b: number, c: number) => number)[] = [
  () => 0,
  (a) => a,
  (_, b) => b,
  (a, b) => Math.floor((a + b) / 2),
  paeth,
]

/**
 * The rows of a picture as a PNG holds them before compression, by a second reading of the specification's five
 * filters and of its rule, a byte at a time, which shares no code with the filters the package writes by.
 */
export function secondReading(rows: Uint8Array, count: number, rowLength: number, step: number): Uint8Array {
  const read: number[] = []
  const byteAt = (row: number, index: number) => (row < 0 || index < 0 ? 0 : rows[row * rowLength + index])
  for (let row = 0; row < count; row++) {
    const outputs = PREDICTORS.map((predict) =>
      Array.from({ length: rowLength }, (_, index) => {
        const predicted = predict(byteAt(row, index - step), byteAt(row - 1, index), byteAt(row - 1, index - step))
        return (byteAt(row, index) - predicted + 256) % 256
      }),
    )
    const sums = outputs.map((output) => output.reduce((sum, byte) => sum + (byte < 128 ? byte : 256 - byte), 0))
    const filter = sums.indexOf(Math.min(...sums))
    read.push(filter, ...outputs[filter])
  }
  return Uint8Array.from(read)
}
