import { ALPHA, RGBA_BYTES, type Rgba } from "../../pixels/rgba"
import { unmet, type Box } from "../box"
import { EditRefusal } from "./refusal"

/**
 * Copies a box of a picture, as stored and a row at a time, onto another picture with its top left at `x` and `y`.
 * The box lies inside the one picture, and fits in the other from there.
 */
export function copyBox(from: Rgba, box: Box, onto: Rgba, x: number, y: number): void {
  const length = box.width * RGBA_BYTES
  for (let row = 0; row < box.height; row++) {
    const source = ((box.y + row) * from.width + box.x) * RGBA_BYTES
    onto.data.set(from.data.subarray(source, source + length), ((y + row) * onto.width + x) * RGBA_BYTES)
  }
}

/** The box of a picture. One that does not lie inside the picture is refused. */
export function cropped(pixels: Rgba, box: Box): Rgba {
  const { x, y, width, height } = box
  const whole = [x, y, width, height].every(Number.isInteger)
  const inside = x >= 0 && y >= 0 && width >= 1 && height >= 1
  if (!whole || !inside || x + width > pixels.width || y + height > pixels.height) {
    throw new EditRefusal(
      `The box does not lie inside the picture, which is ${pixels.width} by ${pixels.height} pixels there.`,
      { width: pixels.width, height: pixels.height },
    )
  }
  const made: Rgba = { width, height, data: new Uint8Array(width * height * RGBA_BYTES) }
  copyBox(pixels, box, made, 0, 0)
  return made
}

/** A picture cut to the box around what shows: every pixel of at least an alpha, which is 1 where none is given. */
export function trimmed(pixels: Rgba, atLeast = 1): { pixels: Rgba; box: Box } {
  const { width, height, data } = pixels
  const met = unmet(width, height)
  let at = ALPHA
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++, at += RGBA_BYTES) {
      if (data[at] < atLeast) continue
      if (x < met.left) met.left = x
      if (x > met.right) met.right = x
      // The rows are met from the top, so the first is the top one and the latest the bottom one.
      if (y < met.top) met.top = y
      met.bottom = y
    }
  }
  if (met.right < 0) {
    const message =
      atLeast === 1
        ? "Every pixel of the picture is fully transparent, so there is no box to trim it to."
        : `No pixel of the picture has an alpha of at least ${atLeast}, so there is no box to trim it to.`
    throw new EditRefusal(message, { at_least: atLeast })
  }
  const box = { x: met.left, y: met.top, width: met.right - met.left + 1, height: met.bottom - met.top + 1 }
  return { pixels: cropped(pixels, box), box }
}
