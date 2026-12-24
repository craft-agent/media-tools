/**
 * A picture's pixels as 8-bit RGBA in rows from the top, with alpha not multiplied in: 0 is transparent and 255
 * opaque.
 */
export type Rgba = {
  width: number
  height: number
  /** Four bytes a pixel: red, green, blue and alpha. `width * height * 4` of them. */
  data: Uint8Array
}

/** The bytes one pixel takes. */
export const RGBA_BYTES = 4

/** Where the green, the blue and the alpha of a pixel stand among its bytes, after its red. */
export const GREEN = 1
export const BLUE = 2
export const ALPHA = 3

/** The alpha of a pixel that hides what lies under it. */
export const OPAQUE = 255
