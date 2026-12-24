import { ToolError } from "../../errors"
import { ALPHA, BLUE, GREEN, OPAQUE, RGBA_BYTES } from "../rgba"
import { colorRow } from "./color"
import { colorSide, frameBytes, type ChannelOrder, type FrameLayout, type LumaColor } from "./layouts"
import { matrixOf, rgbRow } from "./matrix"

/** The pixels of a frame of gray, each byte the red, the green and the blue of an opaque pixel. */
function grayPixels(frame: Uint8Array): Uint8Array {
  const pixels = new Uint8Array(frame.length * RGBA_BYTES)
  for (let index = 0, to = 0; index < frame.length; index++, to += RGBA_BYTES) {
    const gray = frame[index]
    pixels[to] = gray
    pixels[to + GREEN] = gray
    pixels[to + BLUE] = gray
    pixels[to + ALPHA] = OPAQUE
  }
  return pixels
}

/** Puts the four bytes of each pixel of a packed frame in the order of RGBA, where they lie. */
function reorder(frame: Uint8Array, order: ChannelOrder): Uint8Array {
  const { red, green, blue, alpha } = order
  for (let at = 0; at < frame.length; at += RGBA_BYTES) {
    const r = frame[at + red]
    const g = frame[at + green]
    const b = frame[at + blue]
    const a = frame[at + alpha]
    frame[at] = r
    frame[at + GREEN] = g
    frame[at + BLUE] = b
    frame[at + ALPHA] = a
  }
  return frame
}

/** The pixels of a frame of four planes, one a channel. */
function interleave(frame: Uint8Array, order: ChannelOrder): Uint8Array {
  const size = frame.length / RGBA_BYTES
  const red = order.red * size
  const green = order.green * size
  const blue = order.blue * size
  const alpha = order.alpha * size
  const pixels = new Uint8Array(frame.length)
  for (let index = 0, to = 0; index < size; index++, to += RGBA_BYTES) {
    pixels[to] = frame[red + index]
    pixels[to + GREEN] = frame[green + index]
    pixels[to + BLUE] = frame[blue + index]
    pixels[to + ALPHA] = frame[alpha + index]
  }
  return pixels
}

/** The pixels of a frame of luma and color, opaque where its layout has no plane of alpha. */
function fromLumaColor(frame: Uint8Array, layout: LumaColor, width: number, height: number): Uint8Array {
  const { across, down } = layout
  const plane = { width: colorSide(width, across), height: colorSide(height, down) }
  const size = width * height
  const blueStart = size
  const redStart = blueStart + plane.width * plane.height
  const alphaStart = redStart + plane.width * plane.height
  const matrix = matrixOf(layout.range)
  const blue = new Uint8Array(width)
  const red = new Uint8Array(width)
  const pixels = new Uint8Array(size * RGBA_BYTES)
  for (let y = 0; y < height; y++) {
    colorRow(frame, blueStart, plane, across, down, y, blue)
    colorRow(frame, redStart, plane, across, down, y, red)
    rgbRow(matrix, frame, y * width, blue, red, width, pixels, y * width * RGBA_BYTES)
  }
  for (let index = 0, to = ALPHA; index < size; index++, to += RGBA_BYTES) {
    pixels[to] = layout.alpha ? frame[alphaStart + index] : OPAQUE
  }
  return pixels
}

/**
 * The pixels of a frame as 8-bit RGBA. `frame` holds exactly the bytes a frame of the layout takes at this size
 * and is the caller's own to change: a packed frame is reordered where it lies, and what is returned is then the
 * frame itself.
 */
export function rgbaOf(frame: Uint8Array, layout: FrameLayout, width: number, height: number): Uint8Array {
  if (frame.length !== frameBytes(layout, width, height)) {
    throw new ToolError("internal_error", "A frame is converted from exactly the bytes its layout takes.")
  }
  switch (layout.kind) {
    case "gray":
      return grayPixels(frame)
    case "packed":
      return reorder(frame, layout.order)
    case "planes":
      return interleave(frame, layout.order)
    case "luma_color":
      return fromLumaColor(frame, layout, width, height)
  }
}
