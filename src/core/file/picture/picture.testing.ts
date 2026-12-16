import { be, bytesOf } from "../file.testing"
import { PictureError } from "./error"

type Part = number | string | ArrayLike<number>

/** The eight bytes a PNG starts with. */
export const PNG_START = bytesOf(0x89, "PNG", 0x0d, 0x0a, 0x1a, 0x0a)

/** A chunk of a PNG: its length, its type, its data, and four bytes where its checksum stands, which no reader checks. */
export function pngChunk(type: string, ...data: readonly Part[]): Uint8Array {
  const held = bytesOf(...data)
  return bytesOf(be(held.length, 4), type, held, be(0, 4))
}

/** The header chunk of a PNG of 20 by 12 pixels, unless told otherwise. */
export function pngHeader(
  bits: number,
  colorType: number,
  more: { width?: number; height?: number; rest?: Part[] } = {},
): Uint8Array {
  return pngChunk(
    "IHDR",
    be(more.width ?? 20, 4),
    be(more.height ?? 12, 4),
    bits,
    colorType,
    ...(more.rest ?? [0, 0, 0]),
  )
}

/** A chunk of picture data, and the chunk a PNG ends with. */
export const PNG_DATA = pngChunk("IDAT", new Uint8Array(10))
export const PNG_END = pngChunk("IEND")

/** The sentence of the error a reader gave for a picture whose header does not fit its file. */
export async function unfitOf(reading: Promise<unknown>): Promise<string> {
  const error = await reading.then(
    () => undefined,
    (thrown: unknown) => thrown,
  )
  if (!(error instanceof PictureError)) throw new Error(`The reader gave no PictureError: ${String(error)}`)
  return error.message
}
