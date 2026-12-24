import type { Size } from "../../file/picture/types"
import { ALPHA, BLUE, GREEN, OPAQUE, RGBA_BYTES, type Rgba } from "../../pixels/rgba"
import { channelsOf, type Rgb } from "../hex"
import { copyBox } from "./crop"
import { EditRefusal } from "./refusal"
import { scaled } from "./scale"
import type { ScaleRule } from "./weights"
import { roundedOf } from "./whole"

/** The nine places a picture lies at on its canvas. */
export const PLACES = [
  "top_left",
  "top",
  "top_right",
  "left",
  "middle",
  "right",
  "bottom_left",
  "bottom",
  "bottom_right",
] as const

/** One of the nine places. */
export type Place = (typeof PLACES)[number]

/** The three ways of a fit. */
export const FIT_MODES = ["contain", "cover", "pad"] as const

/** One of the three ways of a fit. */
export type FitMode = (typeof FIT_MODES)[number]

/** What fills the canvas where the picture does not reach: one opaque color, or full transparency. */
export type Fill = Rgb | "transparent"

/** A count of pixels on each of the four sides. */
export type Sides = {
  left: number
  top: number
  right: number
  bottom: number
}

/** How a fit brings a picture onto its canvas. */
export type FitMapping = {
  /** The size the picture is scaled to, and its own where it is not scaled. */
  scaled: Size
  /** Where the top left of the scaled picture lies on the canvas: under 0 where the picture is cut there. */
  x: number
  y: number
  /** What is filled of the canvas on each side, and what is cut of the scaled picture, in pixels of the canvas. */
  filled: Sides
  cut: Sides
}

/** A fit: its way, its canvas and its place, with what its way uses of a fill and of a rule of scaling. */
export type Fit =
  | { mode: "contain"; canvas: Size; place: Place; fill: Fill; rule: ScaleRule }
  | { mode: "cover"; canvas: Size; place: Place; rule: ScaleRule }
  | { mode: "pad"; canvas: Size; place: Place; fill: Fill }

/** Where along an axis a picture lies on its canvas. */
type Stand = "start" | "middle" | "end"

/** Where a picture at each place lies, across and down. */
const STANDS: Readonly<Record<Place, readonly [across: Stand, down: Stand]>> = {
  top_left: ["start", "start"],
  top: ["middle", "start"],
  top_right: ["end", "start"],
  left: ["start", "middle"],
  middle: ["middle", "middle"],
  right: ["end", "middle"],
  bottom_left: ["start", "end"],
  bottom: ["middle", "end"],
  bottom_right: ["end", "end"],
}

/** The size a picture is scaled to by containing or by covering. */
export function scaledSize(picture: Size, canvas: Size, mode: "contain" | "cover"): Size {
  const { width: w, height: h } = picture
  const { width: W, height: H } = canvas
  // The ratios `W / w` and `H / h`, compared as whole numbers.
  const widthDecides = mode === "contain" ? W * h <= H * w : W * h >= H * w
  return widthDecides
    ? { width: W, height: Math.max(1, roundedOf(h * W, w)) }
    : { width: Math.max(1, roundedOf(w * H, h)), height: H }
}

/** What lies before the picture of a count of pixels that is left over or cut along an axis: the rest lies after. */
function before(count: number, stand: Stand): number {
  if (stand === "start") return 0
  return stand === "middle" ? Math.floor(count / 2) : count
}

/** What is filled of the canvas and cut of the picture along one axis, before the picture and after it. */
function along(length: number, canvas: number, stand: Stand) {
  const leftOver = Math.max(0, canvas - length)
  const over = Math.max(0, length - canvas)
  const filledBefore = before(leftOver, stand)
  const cutBefore = before(over, stand)
  return { filledBefore, filledAfter: leftOver - filledBefore, cutBefore, cutAfter: over - cutBefore }
}

/** How a fit brings a picture of a size onto a canvas. Padding a picture larger than the canvas is refused. */
export function mappingOf(picture: Size, canvas: Size, mode: FitMode, place: Place): FitMapping {
  if (mode === "pad" && (picture.width > canvas.width || picture.height > canvas.height)) {
    throw new EditRefusal(
      `The picture is ${picture.width} by ${picture.height} pixels, larger than the canvas of ${canvas.width} by ${canvas.height} it is to be padded into.`,
      { width: picture.width, height: picture.height, canvas_width: canvas.width, canvas_height: canvas.height },
    )
  }
  const size = mode === "pad" ? { width: picture.width, height: picture.height } : scaledSize(picture, canvas, mode)
  const [standAcross, standDown] = STANDS[place]
  const across = along(size.width, canvas.width, standAcross)
  const down = along(size.height, canvas.height, standDown)
  return {
    scaled: size,
    x: across.filledBefore - across.cutBefore,
    y: down.filledBefore - down.cutBefore,
    filled: {
      left: across.filledBefore,
      top: down.filledBefore,
      right: across.filledAfter,
      bottom: down.filledAfter,
    },
    cut: { left: across.cutBefore, top: down.cutBefore, right: across.cutAfter, bottom: down.cutAfter },
  }
}

/** A canvas with every pixel filled. */
function canvasOf({ width, height }: Size, fill: Fill): Rgba {
  const data = new Uint8Array(width * height * RGBA_BYTES)
  if (fill !== "transparent") {
    const [red, green, blue] = channelsOf(fill)
    for (let at = 0; at < data.length; at += RGBA_BYTES) {
      data[at] = red
      data[at + GREEN] = green
      data[at + BLUE] = blue
      data[at + ALPHA] = OPAQUE
    }
  }
  return { width, height, data }
}

/**
 * A picture fitted onto a canvas, with how it came onto it. A picture padded into a canvas of its own size is given
 * back as it is, the same pixels and no copy of them: no operation writes to a picture it is given.
 */
export function fitted(pixels: Rgba, fit: Fit): { pixels: Rgba; mapping: FitMapping } {
  const mapping = mappingOf(pixels, fit.canvas, fit.mode, fit.place)
  const { filled, cut } = mapping
  const part =
    fit.mode === "pad"
      ? pixels
      : scaled(pixels, mapping.scaled, fit.rule, {
          x: cut.left,
          y: cut.top,
          width: mapping.scaled.width - cut.left - cut.right,
          height: mapping.scaled.height - cut.top - cut.bottom,
        })
  // Covering leaves nothing of its canvas to fill, and names no fill.
  if (fit.mode === "cover" || Object.values(filled).every((count) => count === 0)) return { pixels: part, mapping }
  const canvas = canvasOf(fit.canvas, fit.fill)
  copyBox(part, { x: 0, y: 0, width: part.width, height: part.height }, canvas, filled.left, filled.top)
  return { pixels: canvas, mapping }
}
