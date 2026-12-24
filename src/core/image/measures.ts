import type { Rgba } from "../pixels/rgba"
import type { Cut, CutList } from "../result"
import { NONE_SHOWS } from "./alpha"
import { boxOf } from "./box"
import { countColors } from "./colors"
import { hexOf, parseHex, type Rgb } from "./hex"
import { countKeys } from "./keys"
import { contrastOf } from "./luminance"
import { measurePalette } from "./palette"
import {
  COLOR_DISTANCE,
  CONTRAST_METHOD,
  EXACT_TOLERANCE,
  type CutListName,
  type ImageContrast,
  type ImageKeyColor,
  type ImagePalette,
  type ImageReadInput,
  type ImageReadOutput,
} from "./schemas"

/** What a result says of the colors of a picture's pixels. */
export type ColorMeasures = Pick<ImageReadOutput, "colors" | "key_colors" | "palette" | "contrast" | "absent">

/** The name `cut` counts the colors by. */
const COLOR_LIST = "colors.list" satisfies CutListName

/** The name `cut` counts the places of the first pixels of every key color by. */
const KEY_PLACES = "key_colors.first" satisfies CutListName

/** Why a key color that no pixel matches has no box. */
const NONE_MATCHES = "No pixel that shows matches the color."

/** Why a picture with no opaque pixel has no contrast. */
const NONE_OPAQUE = "No pixel is opaque, so the picture has no most common opaque color."

/**
 * What is left of each key color a call gives, with what is left out of their places counted into `counts` under
 * `name`.
 */
export function keyColorsOf(
  pixels: Rgba,
  given: NonNullable<ImageReadInput["key_colors"]>,
  limit: number,
  counts: Cut,
  name: string,
): ImageKeyColor[] {
  const keys = given.map(({ hex, tolerance = EXACT_TOLERANCE }) => ({ rgb: parseHex(hex), tolerance }))
  const found = countKeys(pixels, keys, limit)
  const left = found.reduce((sum, { opaque, partial, first }) => sum + opaque + partial - first.length, 0)
  if (left > 0) counts[name] = left
  return found.map(({ opaque, partial, extent, first }, index) => {
    const { rgb, tolerance } = keys[index]!
    const box = boxOf(extent, pixels)
    return {
      hex: hexOf(rgb),
      tolerance,
      opaque,
      partial,
      ...(box === undefined ? {} : { box }),
      first,
      ...(box === undefined ? { absent: { box: NONE_MATCHES } } : {}),
    }
  })
}

/** How far a picture is from the palette a call gives. */
function paletteOf(
  pixels: Rgba,
  { colors, tolerance = EXACT_TOLERANCE }: NonNullable<ImageReadInput["palette"]>,
): ImagePalette {
  const { opaque, partial, largest } = measurePalette(pixels, colors.map(parseHex), tolerance)
  const measured = { tolerance, distance: COLOR_DISTANCE, off: { opaque, partial } } as const
  if (largest === undefined) return { ...measured, absent: { largest: NONE_SHOWS } }
  const { distance, x, y, rgb } = largest
  return { ...measured, largest: { distance, x, y, hex: hexOf(rgb) } }
}

/** The contrast of a color against each backdrop a call gives. */
function contrastAgainst(color: Rgb, backdrops: readonly string[]): ImageContrast {
  const against = backdrops.map((given) => {
    const backdrop = parseHex(given)
    return { backdrop: hexOf(backdrop), ratio: contrastOf(color, backdrop) }
  })
  return { method: CONTRAST_METHOD, hex: hexOf(color), against }
}

/**
 * The measures of the colors of a picture's pixels that a call asks for, the colors of the opaque pixels always
 * among them. `limit` is the most entries each list holds, and what is left out is counted into `counts`.
 */
export function measureColors(pixels: Rgba, args: ImageReadInput, limit: number, counts: Cut): ColorMeasures {
  const { key_colors, palette, backdrops } = args
  const { distinct, list } = countColors(pixels, limit)
  if (distinct > list.length) counts[COLOR_LIST] = distinct - list.length
  // The list is the most common first, and holds one color where any pixel is opaque.
  const [common] = list
  return {
    colors: { distinct, list: list.map((color) => ({ hex: hexOf(color.rgb), pixels: color.pixels })) },
    ...(key_colors === undefined ? {} : { key_colors: keyColorsOf(pixels, key_colors, limit, counts, KEY_PLACES) }),
    ...(palette === undefined ? {} : { palette: paletteOf(pixels, palette) }),
    ...(backdrops === undefined || common === undefined ? {} : { contrast: contrastAgainst(common.rgb, backdrops) }),
    ...(backdrops === undefined || common !== undefined ? {} : { absent: { contrast: NONE_OPAQUE } }),
  }
}

/** The lists of those measures that can be cut to keep a result within its bytes. */
export function colorLists({ colors, key_colors = [] }: ColorMeasures): CutList[] {
  return [
    ...(colors === undefined ? [] : [{ name: COLOR_LIST, entries: colors.list }]),
    ...key_colors.map(({ first }) => ({ name: KEY_PLACES, entries: first })),
  ]
}
