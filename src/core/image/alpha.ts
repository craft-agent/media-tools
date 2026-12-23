import { decimalOf } from "../decimal"
import { ALPHA, OPAQUE, RGBA_BYTES, type Rgba } from "../pixels/rgba"
import { placed } from "./box"
import type { ImageAlpha, ImageBox } from "./schemas"

/** The decimals the mean alpha is kept to. */
const MEAN_DIGITS = 3

/** Why a picture in which no pixel shows has no box. */
const NONE_SHOWS = "Every pixel is fully transparent."

/** The first and the last column and row in which a pixel of a kind was met; the last is -1 where none was. */
type Extent = { left: number; top: number; right: number; bottom: number }

/** The extent in a picture of this size before any pixel of a kind is met. */
const unmet = (width: number, height: number): Extent => ({ left: width, top: height, right: -1, bottom: -1 })

/** The box of an extent as a result gives it, and none where no pixel was met. */
function boxOf({ left, top, right, bottom }: Extent, picture: Rgba): ImageBox | undefined {
  if (right < 0) return undefined
  return placed({ x: left, y: top, width: right - left + 1, height: bottom - top + 1 }, picture)
}

/**
 * What the alpha of a picture's pixels counts, with the box of those that show and, where asked, of those of at
 * least an alpha.
 */
export function measureAlpha(pixels: Rgba, atLeast?: number): ImageAlpha {
  const { width, height, data } = pixels
  const shown = unmet(width, height)
  const reaching = unmet(width, height)
  let transparent = 0
  let opaque = 0
  let sum = 0
  // A picture holds tens of millions of pixels, so nothing is called and nothing is made for one of them.
  let at = ALPHA
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++, at += RGBA_BYTES) {
      const alpha = data[at]!
      if (alpha === 0) {
        transparent++
        continue
      }
      if (alpha === OPAQUE) opaque++
      sum += alpha
      if (x < shown.left) shown.left = x
      if (x > shown.right) shown.right = x
      // The rows are met from the top, so the first is the top one and the latest the bottom one.
      if (y < shown.top) shown.top = y
      shown.bottom = y
      if (atLeast !== undefined && alpha >= atLeast) {
        if (x < reaching.left) reaching.left = x
        if (x > reaching.right) reaching.right = x
        if (y < reaching.top) reaching.top = y
        reaching.bottom = y
      }
    }
  }
  const count = width * height
  const box = boxOf(shown, pixels)
  const boxAtLeast = boxOf(reaching, pixels)
  const absent: Record<string, string> = {}
  if (box === undefined) absent.box = NONE_SHOWS
  if (atLeast !== undefined && boxAtLeast === undefined) {
    absent.box_at_least = `No pixel has an alpha of at least ${atLeast}.`
  }
  return {
    transparent,
    partial: count - transparent - opaque,
    opaque,
    mean: decimalOf(BigInt(sum), BigInt(count), MEAN_DIGITS),
    ...(box === undefined ? {} : { box }),
    ...(atLeast === undefined || boxAtLeast === undefined ? {} : { box_at_least: { ...boxAtLeast, alpha: atLeast } }),
    ...(Object.keys(absent).length === 0 ? {} : { absent }),
  }
}
