import { ascii, holds } from "../bytes"
import type { Kind } from "../kinds"
import type { Rule } from "./rule"

/** The eight bytes every PNG starts with. */
export const PNG_SIGNATURE: readonly number[] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/** The marker that starts a JPEG image, and the byte every marker after it starts with. */
const JPEG_START = [0xff, 0xd8, 0xff]

const GIF_STARTS = [ascii("GIF87a"), ascii("GIF89a")]

const FLAC_START = ascii("fLaC")

/** How an Ogg page starts: its capture pattern, and the one version of the page structure there is. */
const OGG_START = [...ascii("OggS"), 0]

/** The rule of a kind that is told by the bytes it starts with. */
function startsWith(kind: Kind, ...starts: readonly ArrayLike<number>[]): Rule {
  return (head) => (starts.some((start) => holds(head, start)) ? { kind } : undefined)
}

export const png = startsWith("png", PNG_SIGNATURE)
export const jpeg = startsWith("jpeg", JPEG_START)
export const gif = startsWith("gif", ...GIF_STARTS)
export const flac = startsWith("flac", FLAC_START)
export const ogg = startsWith("ogg", OGG_START)

/** How a RIFF file starts, and how one whose lengths take 64 bits does. */
const RIFF = ascii("RIFF")
const RF64 = ascii("RF64")

/** Where a RIFF file names its form, after its four bytes of length, and the bytes the name takes. */
const FORM_OFFSET = 8
const FORM_BYTES = 4

const WAVE = ascii("WAVE")
const WEBP = ascii("WEBP")

/**
 * A RIFF file is the kind its form names: a WAV, also in the form whose lengths take 64 bits, or a WebP. One that
 * names another form, such as AVI, came close.
 */
export const riff: Rule = (head) => {
  const plain = holds(head, RIFF)
  if (!plain && !holds(head, RF64)) return undefined
  if (holds(head, WAVE, FORM_OFFSET)) return { kind: "wav" }
  if (plain && holds(head, WEBP, FORM_OFFSET)) return { kind: "webp" }
  if (head.length < FORM_OFFSET + FORM_BYTES) return undefined
  return { almost: "It is a RIFF file of another form than WAV and WebP." }
}
