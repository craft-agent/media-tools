import { unfit } from "../../file/picture/error"
import { FILTER_BYTES } from "./passes"

/** The filters a row of a PNG can have, by the byte before it. */
export const NONE = 0
export const SUB = 1
export const UP = 2
export const AVERAGE = 3
export const PAETH = 4

/**
 * Paeth's neighbor of a byte: of the one to its left, the one above it and the one to its upper left, that which
 * lies nearest to `left + up - upperLeft`, taken in that order.
 */
export function paethNeighbor(left: number, up: number, upperLeft: number): number {
  const fromLeft = up - upperLeft
  const fromUp = left - upperLeft
  const toLeft = Math.abs(fromLeft)
  const toUp = Math.abs(fromUp)
  const toUpperLeft = Math.abs(fromLeft + fromUp)
  return toLeft <= toUp && toLeft <= toUpperLeft ? left : toUp <= toUpperLeft ? up : upperLeft
}

/** Adds to each byte of a row the one `step` to its left. */
function addLeft(data: Uint8Array, start: number, end: number, step: number): void {
  for (let index = start + step; index < end; index++) data[index] += data[index - step]
}

/** Adds to each byte of a row the same byte of the row above, which lies `stride` before it. */
function addUp(data: Uint8Array, start: number, end: number, stride: number): void {
  for (let index = start; index < end; index++) data[index] += data[index - stride]
}

/** Adds to each byte of a first row half the one `step` to its left. */
function addHalfLeft(data: Uint8Array, start: number, end: number, step: number): void {
  for (let index = start + step; index < end; index++) data[index] += data[index - step] >> 1
}

/** Adds to each byte of a row the mean of the one to its left and the one above it, rounded down. */
function addAverage(data: Uint8Array, start: number, end: number, step: number, stride: number): void {
  for (let index = start; index < start + step; index++) data[index] += data[index - stride] >> 1
  for (let index = start + step; index < end; index++) {
    data[index] += (data[index - step] + data[index - stride]) >> 1
  }
}

/** Adds to each byte of a row Paeth's neighbor of it. A first pixel has no neighbor but the one above it. */
function addPaeth(data: Uint8Array, start: number, end: number, step: number, stride: number): void {
  for (let index = start; index < start + step; index++) data[index] += data[index - stride]
  for (let index = start + step; index < end; index++) {
    data[index] += paethNeighbor(data[index - step], data[index - stride], data[index - stride - step])
  }
}

/**
 * Undoes the filters of one pass's rows, in place. `data` holds, from `offset` on, `rows` rows of `rowLength`
 * bytes each, every one behind the byte of its filter; `step` is the bytes one pixel takes, and 1 where it takes
 * less than one.
 */
export function unfilter(data: Uint8Array, offset: number, rows: number, rowLength: number, step: number): void {
  const stride = FILTER_BYTES + rowLength
  for (let row = 0; row < rows; row++) {
    const filter = data[offset + row * stride]
    const start = offset + row * stride + FILTER_BYTES
    const end = start + rowLength
    // Above the first row of a pass lie zeros, which leaves each filter that looks there a shorter one.
    switch (filter) {
      case NONE:
        break
      case SUB:
        addLeft(data, start, end, step)
        break
      case UP:
        if (row > 0) addUp(data, start, end, stride)
        break
      case AVERAGE:
        if (row > 0) addAverage(data, start, end, step, stride)
        else addHalfLeft(data, start, end, step)
        break
      case PAETH:
        if (row > 0) addPaeth(data, start, end, step, stride)
        else addLeft(data, start, end, step)
        break
      default:
        throw unfit("A row of its picture data has a filter no PNG has.")
    }
  }
}
