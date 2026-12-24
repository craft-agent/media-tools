import { turned, type Orientation } from "../../file/picture/types"
import { ALPHA, BLUE, GREEN, RGBA_BYTES, type Rgba } from "../../pixels/rgba"

/** How the pixels of a picture that is shown are met in the stored one, counted in pixels. */
type Walk = {
  /** The stored pixel at the top left of what is shown. */
  origin: number
  /** How far apart the stored pixels of two neighbors are: of two side by side, and of one above the other. */
  across: number
  down: number
}

/** The walk that shows a stored picture of a size by an orientation. */
function walkOf(width: number, height: number, { mirror, turn }: Orientation): Walk {
  /** The stored pixel at a column and a row of the picture once it is mirrored, where it is to be. */
  const at = (x: number, y: number) => y * width + (mirror ? width - 1 - x : x)
  /** The step to the next column of the mirrored picture. */
  const column = mirror ? -1 : 1
  switch (turn) {
    case 0:
      return { origin: at(0, 0), across: column, down: width }
    case 90:
      return { origin: at(0, height - 1), across: -width, down: column }
    case 180:
      return { origin: at(width - 1, height - 1), across: -column, down: -width }
    case 270:
      return { origin: at(width - 1, 0), across: width, down: -column }
  }
}

/** A picture as it is to be shown: mirrored left to right where the orientation says so, then turned clockwise. */
export function shown(pixels: Rgba, orientation: Orientation): Rgba {
  const { data } = pixels
  const { width, height } = turned(pixels, orientation)
  const { origin, across, down } = walkOf(pixels.width, pixels.height, orientation)
  const made = new Uint8Array(data.length)
  let to = 0
  for (let y = 0; y < height; y++) {
    let from = (origin + y * down) * RGBA_BYTES
    for (let x = 0; x < width; x++, from += across * RGBA_BYTES, to += RGBA_BYTES) {
      made[to] = data[from]
      made[to + GREEN] = data[from + GREEN]
      made[to + BLUE] = data[from + BLUE]
      made[to + ALPHA] = data[from + ALPHA]
    }
  }
  return { width, height, data: made }
}
