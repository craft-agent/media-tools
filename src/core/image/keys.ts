import { ALPHA, BLUE, GREEN, OPAQUE, RGBA_BYTES, type Rgba } from "../pixels/rgba"
import { unmet, type Extent } from "./box"
import { channelsOf, type Rgb } from "./hex"

/** A color to count what is left of, with the most a channel may differ from it. */
export type KeyColor = { rgb: Rgb; tolerance: number }

/** What is left of one key color: the pixels that show and match it, where they lie, and where the first are. */
export type KeyCount = { opaque: number; partial: number; extent: Extent; first: { x: number; y: number }[] }

/**
 * For each key color, in the order given: the pixels that show and match it. `most` is the most places kept of
 * each.
 */
export function countKeys(pixels: Rgba, keys: readonly KeyColor[], most: number): KeyCount[] {
  const { width, height, data } = pixels
  const sought = keys.map(({ rgb, tolerance }) => {
    const [red, green, blue] = channelsOf(rgb)
    const found: KeyCount = { opaque: 0, partial: 0, extent: unmet(width, height), first: [] }
    return { red, green, blue, tolerance, found }
  })
  // A picture holds tens of millions of pixels, so nothing is made for one of them but the place of a kept match.
  let at = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++, at += RGBA_BYTES) {
      const alpha = data[at + ALPHA]!
      if (alpha === 0) continue
      const red = data[at]!
      const green = data[at + GREEN]!
      const blue = data[at + BLUE]!
      for (let index = 0; index < sought.length; index++) {
        const key = sought[index]!
        if (
          Math.abs(red - key.red) > key.tolerance ||
          Math.abs(green - key.green) > key.tolerance ||
          Math.abs(blue - key.blue) > key.tolerance
        ) {
          continue
        }
        const { found } = key
        if (alpha === OPAQUE) found.opaque++
        else found.partial++
        const { extent } = found
        if (x < extent.left) extent.left = x
        if (x > extent.right) extent.right = x
        // The rows are met from the top, so the first is the top one and the latest the bottom one.
        if (y < extent.top) extent.top = y
        extent.bottom = y
        if (found.first.length < most) found.first.push({ x, y })
      }
    }
  }
  return sought.map(({ found }) => found)
}
