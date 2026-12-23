import type { ImageBox } from "./schemas"

/** A box of pixels in a picture: its top left corner and its size. */
export type Box = { x: number; y: number; width: number; height: number }

/** A box as a result gives it: with its margins to the picture's four edges and the offset of its middle. */
export function placed(box: Box, picture: { width: number; height: number }): ImageBox {
  const { x, y, width, height } = box
  return {
    x,
    y,
    width,
    height,
    margins: { left: x, top: y, right: picture.width - x - width, bottom: picture.height - y - height },
    offset: { x: (2 * x + width - picture.width) / 2, y: (2 * y + height - picture.height) / 2 },
  }
}
