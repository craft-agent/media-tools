/**
 * The color of each pixel of a row, from a plane of color that may hold one sample for two pixels of a row, of a
 * column or of both. Such a sample lies in the middle of the pixels it covers, so a pixel takes three parts of the
 * sample that covers it and one of the next sample on its side, and an edge stands for what lies past it.
 */

/** The size of a plane of color, in samples. */
export type ColorPlane = { width: number; height: number }

/** The quarters of the covering sample and of the next one where one side is halved. */
const ONE_COVERING = 3
const ONE_NEXT = 1

/** The shift that divides by those quarters, and the half that rounds to the nearest. */
const ONE_SHIFT = 2
const ONE_HALF = 2

/**
 * The sixteenths of four samples where both sides are halved: the covering one, each of the two next to it along
 * one side, and the one next to it along both.
 */
const BOTH_COVERING = 9
const BOTH_NEXT = 3
const BOTH_CORNER = 1

/** The shift that divides by those sixteenths, and the half that rounds to the nearest. */
const BOTH_SHIFT = 4
const BOTH_HALF = 8

/**
 * A row of color halved along both sides. `near` is where the row of samples that covers the pixels starts, `far`
 * where the next one on their side does, and `last` is the last column of the plane.
 */
function halvedBoth(frame: Uint8Array, near: number, far: number, last: number, row: Uint8Array): void {
  for (let x = 0; x < row.length; x++) {
    const cx = x >> 1
    // The next sample on its side lies after the covering one for an odd pixel and before it for an even one.
    const nx = x & 1 ? (cx < last ? cx + 1 : last) : cx > 0 ? cx - 1 : 0
    row[x] =
      (BOTH_COVERING * frame[near + cx] +
        BOTH_NEXT * frame[near + nx] +
        BOTH_NEXT * frame[far + cx] +
        BOTH_CORNER * frame[far + nx] +
        BOTH_HALF) >>
      BOTH_SHIFT
  }
}

/** A row of color halved across alone, from the row of samples that starts at `near`. */
function halvedAcross(frame: Uint8Array, near: number, last: number, row: Uint8Array): void {
  for (let x = 0; x < row.length; x++) {
    const cx = x >> 1
    const nx = x & 1 ? (cx < last ? cx + 1 : last) : cx > 0 ? cx - 1 : 0
    row[x] = (ONE_COVERING * frame[near + cx] + ONE_NEXT * frame[near + nx] + ONE_HALF) >> ONE_SHIFT
  }
}

/** A row of color halved down alone, from the rows of samples that start at `near` and `far`. */
function halvedDown(frame: Uint8Array, near: number, far: number, row: Uint8Array): void {
  for (let x = 0; x < row.length; x++) {
    row[x] = (ONE_COVERING * frame[near + x] + ONE_NEXT * frame[far + x] + ONE_HALF) >> ONE_SHIFT
  }
}

/** A row of color that has a sample for every pixel. */
function whole(frame: Uint8Array, near: number, row: Uint8Array): void {
  for (let x = 0; x < row.length; x++) row[x] = frame[near + x]
}

/**
 * Fills `row` with the color of each pixel of row `y` of a picture. The plane starts at `start` among the frame's
 * bytes and holds a sample for `across` pixels of a row and `down` of a column. `row` is as long as the picture is
 * wide.
 */
export function colorRow(
  frame: Uint8Array,
  start: number,
  plane: ColorPlane,
  across: 1 | 2,
  down: 1 | 2,
  y: number,
  row: Uint8Array,
): void {
  const cy = down === 2 ? y >> 1 : y
  const ny = down === 1 ? cy : y & 1 ? Math.min(cy + 1, plane.height - 1) : Math.max(cy - 1, 0)
  const near = start + cy * plane.width
  const far = start + ny * plane.width
  const last = plane.width - 1
  if (across === 2) {
    if (down === 2) halvedBoth(frame, near, far, last, row)
    else halvedAcross(frame, near, last, row)
  } else if (down === 2) halvedDown(frame, near, far, row)
  else whole(frame, near, row)
}
