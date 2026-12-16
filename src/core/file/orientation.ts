import { turned, type Orientation, type Size } from "./picture/types"

/** What one step of a display matrix's turn is: its first numbers are kept in 16 bits after the point. */
const ONE = 65_536

/** How many numbers a display matrix holds, in three rows of three. */
const MATRIX_NUMBERS = 9

/** What the last number of a display matrix is where the matrix has no perspective: 1, kept in 30 bits after the point. */
const NO_PERSPECTIVE = 1_073_741_824

/** One row of a display matrix as ffprobe prints it: the row's number, then its three values. */
const MATRIX_ROW = /^[0-9a-f]+:((?:\s+-?\d{1,10}){3})\s*$/

/**
 * The orientation each matrix of a turn or a flip gives, by its first two rows' first two numbers as `a b c d`,
 * each of them -1, 0 or 1. A matrix takes a point of the stored picture, `p` across and `q` down, to
 * `a·p + c·q` across and `b·p + d·q` down: `0 1 -1 0` takes the top left to the top right, a quarter turn
 * clockwise. Each pair of a mirror and a turn was held against the frames a decoder shows.
 */
const ORIENTATIONS: Readonly<Record<string, Orientation>> = {
  "1 0 0 1": { mirror: false, turn: 0 },
  "0 1 -1 0": { mirror: false, turn: 90 },
  "-1 0 0 -1": { mirror: false, turn: 180 },
  "0 -1 1 0": { mirror: false, turn: 270 },
  "-1 0 0 1": { mirror: true, turn: 0 },
  "0 -1 -1 0": { mirror: true, turn: 90 },
  "1 0 0 -1": { mirror: true, turn: 180 },
  "0 1 1 0": { mirror: true, turn: 270 },
}

/**
 * The nine numbers of a display matrix as ffprobe prints it: three lines, each a row's number and its three
 * values. Undefined when the text is no such matrix.
 */
export function parseMatrix(printed: unknown): number[] | undefined {
  if (typeof printed !== "string") return undefined
  const numbers: number[] = []
  for (const line of printed.split("\n")) {
    if (line.trim() === "") continue
    const row = MATRIX_ROW.exec(line)
    if (row === null) return undefined
    numbers.push(...row[1]!.trim().split(/\s+/).map(Number))
  }
  return numbers.length === MATRIX_NUMBERS ? numbers : undefined
}

/**
 * The orientation a display matrix gives: one of the eight turns and flips that keep a picture on its grid, or
 * undefined for any other matrix, such as a turn by 30 degrees or one with a perspective. The matrix is
 * `a b u`, `c d v`, `x y w`, row by row: `a b c d` turn and flip, `u v w` are 0, 0 and 1 where there is no
 * perspective, and `x y` move the picture, which is not a matter of how it is turned and is not read.
 */
export function orientationOf(matrix: readonly number[]): Orientation | undefined {
  const [a, b, u, c, d, v, , , w] = matrix
  if (u !== 0 || v !== 0 || w !== NO_PERSPECTIVE) return undefined
  const steps = [a, b, c, d].map((value) => (value === undefined ? Number.NaN : value / ONE))
  return steps.every((step) => step === 0 || step === 1 || step === -1) ? ORIENTATIONS[steps.join(" ")] : undefined
}

/**
 * The size a stored picture is shown at: its width by the sample aspect ratio, rounded to the nearest pixel with
 * a half away from zero, and then its orientation. Undefined where that leaves the picture no pixel of width, or
 * more of them than a number holds exactly.
 */
export function shownSize(
  stored: Size,
  samples: { num: number; den: number },
  orientation: Orientation,
): Size | undefined {
  const den = BigInt(samples.den)
  const width = (2n * BigInt(stored.width) * BigInt(samples.num) + den) / (2n * den)
  if (width < 1n || width > BigInt(Number.MAX_SAFE_INTEGER)) return undefined
  return turned({ width: Number(width), height: stored.height }, orientation)
}
