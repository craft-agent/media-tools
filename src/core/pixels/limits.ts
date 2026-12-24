import { ToolError } from "../errors"

/** The most pixels of an image a read holds whole. */
export const MAX_IMAGE_PIXELS = 48_000_000

/** The longest side of an image a read holds. */
export const MAX_IMAGE_SIDE = 32_767

/** The most bytes the file of an image may take. */
export const MAX_IMAGE_BYTES = 268_435_456

/** A limit as a message writes it. */
export const written = (limit: number) => limit.toLocaleString("en-US")

/** Refuses a file that takes more bytes than an image a read holds may. */
export function refuseLargeFile(sizeBytes: number): void {
  if (sizeBytes > MAX_IMAGE_BYTES) {
    throw new ToolError(
      "invalid_argument",
      `The file takes more than the ${written(MAX_IMAGE_BYTES)} bytes the file of an image may take.`,
      { details: { limit_bytes: MAX_IMAGE_BYTES } },
    )
  }
}

/** Refuses a picture with a longer side, or with more pixels, than a read holds whole. The side is looked at first. */
export function refuseLargePicture(size: { width: number; height: number }): void {
  if (size.width > MAX_IMAGE_SIDE || size.height > MAX_IMAGE_SIDE) {
    throw new ToolError(
      "invalid_argument",
      `The image has a side of more than ${written(MAX_IMAGE_SIDE)} pixels, the longest a read holds.`,
      { details: { limit_side: MAX_IMAGE_SIDE } },
    )
  }
  if (size.width * size.height > MAX_IMAGE_PIXELS) {
    throw new ToolError(
      "invalid_argument",
      `The image has more than ${written(MAX_IMAGE_PIXELS)} pixels, the most a read holds whole.`,
      { details: { limit_pixels: MAX_IMAGE_PIXELS } },
    )
  }
}
