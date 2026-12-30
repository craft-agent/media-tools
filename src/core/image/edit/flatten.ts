import { ALPHA, BLUE, GREEN, OPAQUE, RGBA_BYTES, type Rgba } from "../../pixels/rgba"
import { channelsOf, type Rgb } from "../hex"
import { roundedOf } from "./whole"

/**
 * A channel of a pixel of an alpha laid over that channel of an opaque color: the two mixed by the alpha and what it
 * lacks of 255, over 255, rounded to the nearest. No such mix lies halfway between two values: 255 is odd.
 */
function over(channel: number, alpha: number, under: number): number {
  return roundedOf(channel * alpha + under * (OPAQUE - alpha), OPAQUE)
}

/** A picture with every pixel laid over one opaque color. */
export function flattened(pixels: Rgba, color: Rgb): Rgba {
  const { width, height, data } = pixels
  const [red, green, blue] = channelsOf(color)
  const made = new Uint8Array(data.length)
  for (let at = 0; at < data.length; at += RGBA_BYTES) {
    const alpha = data[at + ALPHA]
    made[at] = over(data[at], alpha, red)
    made[at + GREEN] = over(data[at + GREEN], alpha, green)
    made[at + BLUE] = over(data[at + BLUE], alpha, blue)
    made[at + ALPHA] = OPAQUE
  }
  return { width, height, data: made }
}
