/**
 * One pass of a picture: where it starts, how far apart its pixels lie across and down, and how many it holds
 * each way.
 */
export type Pass = { x0: number; y0: number; dx: number; dy: number; width: number; height: number }

/** The bits of one byte. */
export const BITS_PER_BYTE = 8

/** The bits of the lowest byte of a number. */
export const BYTE_MASK = 0xff

/** The bytes the filter of a row takes, before the row. */
export const FILTER_BYTES = 1

/** Where a pass starts and how far apart its pixels lie: `[x0, y0, dx, dy]`. */
type Grid = readonly [number, number, number, number]

/** The grid of a picture stored in one pass. */
const ONE_PASS: readonly Grid[] = [[0, 0, 1, 1]]

/** The grids of a picture stored in seven passes, in the order the file stores them. */
const SEVEN_PASSES: readonly Grid[] = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
]

/** The pixels a pass holds along a side of `side` pixels. */
function held(side: number, start: number, step: number): number {
  return side > start ? Math.ceil((side - start) / step) : 0
}

/**
 * The passes that hold a pixel, in the order the file stores them: one for a picture stored in one pass, and up
 * to seven of one stored in seven.
 */
export function passesOf(width: number, height: number, interlaced: boolean): Pass[] {
  return (interlaced ? SEVEN_PASSES : ONE_PASS)
    .map(([x0, y0, dx, dy]) => ({ x0, y0, dx, dy, width: held(width, x0, dx), height: held(height, y0, dy) }))
    .filter((pass) => pass.width > 0 && pass.height > 0)
}

/** The bytes a row of `width` pixels takes, without the byte of its filter. */
export function rowBytes(width: number, channels: number, bits: number): number {
  return Math.ceil((width * channels * bits) / BITS_PER_BYTE)
}

/** The bytes a picture's data inflates to: each row of each pass behind the byte of its filter. */
export function dataBytes(passes: readonly Pass[], channels: number, bits: number): number {
  return passes.reduce((sum, pass) => sum + pass.height * (FILTER_BYTES + rowBytes(pass.width, channels, bits)), 0)
}
