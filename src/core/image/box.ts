import type { Rgba } from "../pixels/rgba"
import type { ImageBox } from "./schemas"

/** A box of pixels in a picture: its top left corner and its size. */
export type Box = { x: number; y: number; width: number; height: number }

/** The first and the last column and row in which a pixel of a kind was met; the last is -1 where none was. */
export type Extent = { left: number; top: number; right: number; bottom: number }

/** The extent in a picture of this size before any pixel of a kind is met. */
export const unmet = (width: number, height: number): Extent => ({ left: width, top: height, right: -1, bottom: -1 })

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

/** The box of an extent as a result gives it, and none where no pixel was met. */
export function boxOf({ left, top, right, bottom }: Extent, picture: Rgba): ImageBox | undefined {
  if (right < 0) return undefined
  return placed({ x: left, y: top, width: right - left + 1, height: bottom - top + 1 }, picture)
}
