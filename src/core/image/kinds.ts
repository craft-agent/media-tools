import type { Kind } from "../file/kinds"
import { IMAGE_KINDS, type ImageKind } from "./schemas"

/** What the refusal of a kind adds, where why its pixels are not taken is the kind's own. */
export const WHY_NOT: Readonly<Partial<Record<Kind, string>>> = {
  ico: " An ICO holds a set of images, and the read measures a file that is one picture.",
  svg: " An SVG has no pixels until it is drawn.",
}

/** Whether a kind is one picture of pixels, which the read measures and an image is written from. */
export function isImageKind(kind: Kind): kind is ImageKind {
  return (IMAGE_KINDS as readonly Kind[]).includes(kind)
}
