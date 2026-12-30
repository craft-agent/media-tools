import { BYTE_MASK, FILTER_BYTES } from "./passes"
import { AVERAGE, NONE, PAETH, paethNeighbor, SUB, UP } from "./unfilter"

/** How much each value of a byte counts in a row's sum: its magnitude when it is read as a signed number. */
const MAGNITUDE = Uint8Array.from({ length: BYTE_MASK + 1 }, (_, value) => Math.min(value, BYTE_MASK + 1 - value))

/**
 * The filter whose output of one row has the smallest sum of magnitudes, and of two with the same sum the one with
 * the lower number. The row starts at `at` in `rows`, and the row above it at `aboveAt` in `above`.
 */
function filterOf(
  rows: Uint8Array,
  at: number,
  above: Uint8Array,
  aboveAt: number,
  length: number,
  step: number,
): number {
  let none = 0
  let sub = 0
  let up = 0
  let average = 0
  let paeth = 0
  for (let index = 0; index < length; index++) {
    const byte = rows[at + index]
    const left = index < step ? 0 : rows[at + index - step]
    const upper = above[aboveAt + index]
    const upperLeft = index < step ? 0 : above[aboveAt + index - step]
    none += MAGNITUDE[byte]
    sub += MAGNITUDE[(byte - left) & BYTE_MASK]
    up += MAGNITUDE[(byte - upper) & BYTE_MASK]
    average += MAGNITUDE[(byte - ((left + upper) >> 1)) & BYTE_MASK]
    paeth += MAGNITUDE[(byte - paethNeighbor(left, upper, upperLeft)) & BYTE_MASK]
  }
  let filter = NONE
  let least = none
  if (sub < least) {
    filter = SUB
    least = sub
  }
  if (up < least) {
    filter = UP
    least = up
  }
  if (average < least) {
    filter = AVERAGE
    least = average
  }
  return paeth < least ? PAETH : filter
}

/** What a filter takes from a byte, of the neighbors of that byte. */
function predicted(filter: number, left: number, up: number, upperLeft: number): number {
  switch (filter) {
    case SUB:
      return left
    case UP:
      return up
    case AVERAGE:
      return (left + up) >> 1
    case PAETH:
      return paethNeighbor(left, up, upperLeft)
    default:
      return 0
  }
}

/**
 * The rows of a picture as a PNG's data holds them before it is compressed: each behind the byte of its filter.
 * `rows` holds `count` rows of `rowLength` bytes each; `step` is the bytes one pixel takes, and 1 where it takes
 * less than one. With `choose` false every row has no filter, as the rows of a palette have.
 */
export function filtered(
  rows: Uint8Array,
  count: number,
  rowLength: number,
  step: number,
  choose: boolean,
): Uint8Array {
  const stride = FILTER_BYTES + rowLength
  const data = new Uint8Array(count * stride)
  // Above the first row lie zeros.
  const zeros = new Uint8Array(rowLength)
  for (let row = 0; row < count; row++) {
    const at = row * rowLength
    const above = row > 0 ? rows : zeros
    const aboveAt = row > 0 ? at - rowLength : 0
    const to = row * stride + FILTER_BYTES
    const filter = choose ? filterOf(rows, at, above, aboveAt, rowLength, step) : NONE
    data[to - FILTER_BYTES] = filter
    for (let index = 0; index < rowLength; index++) {
      const left = index < step ? 0 : rows[at + index - step]
      const upperLeft = index < step ? 0 : above[aboveAt + index - step]
      data[to + index] = rows[at + index] - predicted(filter, left, above[aboveAt + index], upperLeft)
    }
  }
  return data
}
