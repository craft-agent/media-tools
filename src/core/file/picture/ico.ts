import { abortError } from "../../exec"
import { holds, viewOf } from "../bytes"
import type { ByteSource } from "../source"
import { readIcoDirectory, type IcoEntry } from "../tell/ico"
import { PNG_SIGNATURE } from "../tell/signatures"
import { unfit } from "./error"
import { readPng, type PngColor } from "./png"
import type { Transparency } from "./types"

/** How an image of an ICO is stored in the file: as a PNG, or as a bitmap with a mask after it. */
export const ICO_STORAGES = ["png", "bitmap"] as const

export type IcoStorage = (typeof ICO_STORAGES)[number]

/** One image of an ICO, as the image's own header says. */
export type IcoImage = {
  width: number
  height: number
  stored_as: IcoStorage
  /** The bits one pixel takes. */
  bits_per_pixel: number
  transparency: Transparency
}

/** What the directory of an ICO and the headers of its images say. */
export type IcoHeader = {
  /** How many images the directory counts. */
  count: number
  /** The first images, in the directory's order: as many as were asked for. */
  images: IcoImage[]
}

/** The lengths a bitmap's header can say it has, and the bytes every one of them holds at the least. */
const BITMAP_HEADER_LENGTHS: ReadonlySet<number> = new Set([40, 52, 56, 108, 124])
const BITMAP_START_BYTES = 20

/**
 * The bytes of a bitmap's header that are read: as far as the mask that says which bits of a pixel are its
 * transparency, which a header of 56 bytes or more holds at its end.
 */
const BITMAP_READ_BYTES = 56
const ALPHA_MASK_OFFSET = 52

/** The bits of a bitmap's pixel from which the pixel can have a channel for its transparency. */
const BITS_WITH_ALPHA = 32

/** The compression that says a pixel's channels are told by masks, where every other pixel of 32 bits has four. */
const BIT_FIELDS = 3

/** The samples a PNG's pixel takes, by how it stores one. */
const PNG_SAMPLES: Readonly<Record<PngColor, number>> = { gray: 1, palette: 1, gray_alpha: 2, rgb: 3, rgba: 4 }

/** The bytes of one image of an ICO, as a file of its own. */
function imageSource(source: ByteSource, entry: IcoEntry): ByteSource {
  return {
    size: entry.bytes,
    read: (position, length) =>
      source.read(entry.offset + position, Math.min(length, Math.max(0, entry.bytes - position))),
  }
}

/**
 * How a bitmap of an ICO can hold transparency: by a channel where a pixel takes 32 bits, unless masks tell its
 * channels and none of them is for transparency; and by the mask under the picture otherwise.
 */
function bitmapTransparency(view: DataView, headerLength: number, bits: number): Transparency {
  if (bits !== BITS_WITH_ALPHA) return "mask"
  if (view.getUint32(16, true) !== BIT_FIELDS) return "alpha_channel"
  const masked = headerLength >= BITMAP_READ_BYTES && view.byteLength >= BITMAP_READ_BYTES
  return masked && view.getUint32(ALPHA_MASK_OFFSET, true) !== 0 ? "alpha_channel" : "mask"
}

/**
 * Reads the header of one image. A bitmap in an ICO gives twice its height, for the picture and the mask under
 * it.
 */
async function readImage(source: ByteSource, entry: IcoEntry, number: number, signal?: AbortSignal): Promise<IcoImage> {
  const image = imageSource(source, entry)
  const start = await image.read(0, BITMAP_READ_BYTES)
  if (holds(start, PNG_SIGNATURE)) {
    const png = await readPng(image, signal)
    return {
      width: png.width,
      height: png.height,
      stored_as: "png",
      bits_per_pixel: png.bits * PNG_SAMPLES[png.color],
      transparency: png.transparency,
    }
  }
  const view = viewOf(start)
  const headerLength = start.length < BITMAP_START_BYTES ? 0 : view.getUint32(0, true)
  if (!BITMAP_HEADER_LENGTHS.has(headerLength)) throw unfit(`Image ${number} is neither a PNG nor a bitmap.`)
  if (headerLength > entry.bytes) throw unfit(`Image ${number} ends inside the header of its bitmap.`)
  const width = view.getInt32(4, true)
  const doubled = view.getInt32(8, true)
  const bits = view.getUint16(14, true)
  if (width <= 0 || doubled <= 0 || doubled % 2 !== 0) {
    throw unfit(`The bitmap of image ${number} gives a size no image of an ICO has.`)
  }
  return {
    width,
    height: doubled / 2,
    stored_as: "bitmap",
    bits_per_pixel: bits,
    transparency: bitmapTransparency(view, headerLength, bits),
  }
}

/**
 * Reads what an ICO holds: the images its directory counts, and of the first `limit` of them the size, the bits
 * of a pixel and how each can hold transparency, from the image's own header.
 */
export async function readIco(
  head: Uint8Array,
  source: ByteSource,
  limit: number,
  signal?: AbortSignal,
): Promise<IcoHeader> {
  const entries = await readIcoDirectory(head, source)
  if (entries === undefined) throw unfit("Its directory does not fit the file.")
  const images: IcoImage[] = []
  for (const [index, entry] of entries.slice(0, limit).entries()) {
    if (signal?.aborted) throw abortError(signal)
    images.push(await readImage(source, entry, index + 1, signal))
  }
  return { count: entries.length, images }
}
