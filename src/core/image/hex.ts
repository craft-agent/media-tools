/** A color as one whole number: its red in the highest of three bytes, then its green, then its blue. */
export type Rgb = number

/** How a color is written: `#`, then two hexadecimal digits each for red, green and blue, in either case. */
export const HEX_COLOR = /^#[0-9a-fA-F]{6}$/

/** The bits a channel takes in a color. */
export const CHANNEL_BITS = 8

/** The largest value a channel holds. */
export const CHANNEL_MAX = 255

/** How many colors there are: every value of three channels. */
export const COLOR_COUNT = 1 << (3 * CHANNEL_BITS)

/** The digits a channel is written with. */
const CHANNEL_DIGITS = 2

/** The base of those digits. */
const HEX = 16

/** The color three channels make. */
export function rgbOf(red: number, green: number, blue: number): Rgb {
  return (red << (2 * CHANNEL_BITS)) | (green << CHANNEL_BITS) | blue
}

/** The red, the green and the blue of a color. */
export function channelsOf(rgb: Rgb): [red: number, green: number, blue: number] {
  return [rgb >> (2 * CHANNEL_BITS), (rgb >> CHANNEL_BITS) & CHANNEL_MAX, rgb & CHANNEL_MAX]
}

/** The color a text names, which is one {@link HEX_COLOR} fits. */
export function parseHex(hex: string): Rgb {
  return Number.parseInt(hex.slice(1), HEX)
}

/** A color as a result writes it: `#rrggbb`, in lowercase. */
export function hexOf(rgb: Rgb): string {
  return `#${channelsOf(rgb)
    .map((channel) => channel.toString(HEX).padStart(CHANNEL_DIGITS, "0"))
    .join("")}`
}

/**
 * How far two colors are apart: the largest difference of a channel, in levels from 0 to 255. It says how far apart
 * the numbers are, never how visible the difference is.
 */
export function distanceOf(a: Rgb, b: Rgb): number {
  const [red, green, blue] = channelsOf(a)
  const [otherRed, otherGreen, otherBlue] = channelsOf(b)
  return Math.max(Math.abs(red - otherRed), Math.abs(green - otherGreen), Math.abs(blue - otherBlue))
}
