import { ToolError } from "../errors"
import { abortError } from "../exec"
import { KIND_NAMES, type PictureKind } from "./kinds"
import { EndOfFile } from "./picture/cursor"
import { PictureError } from "./picture/error"
import { readGif, type GifHeader } from "./picture/gif"
import { readIco, type IcoHeader } from "./picture/ico"
import { readJpeg, type JpegHeader } from "./picture/jpeg"
import { readPng, type PngHeader } from "./picture/png"
import { readSvg, type SvgHeader } from "./picture/svg"
import { readWebp, type WebpHeader } from "./picture/webp"
import type { ByteSource } from "./source"

/** What the header of a picture of each kind says. */
export type PictureHeaders = {
  png: PngHeader
  jpeg: JpegHeader
  gif: GifHeader
  webp: WebpHeader
  ico: IcoHeader
  svg: SvgHeader
}

/** How a picture is read. */
export type PictureRead = {
  /** The most images of an ICO whose headers are read. */
  limit: number
  signal?: AbortSignal
}

/**
 * The refusal of a picture whose header does not fit its file: `invalid_argument`, in the reader's own sentence on
 * what is wrong. It holds no byte of the file.
 */
function unfitting(kind: PictureKind, what: string): ToolError {
  return new ToolError(
    "invalid_argument",
    `The file starts as ${KIND_NAMES[kind]} does and does not go on as one, so nothing of it is read. ${what}`,
  )
}

/**
 * Reads what the header of a picture says, with no program: the picture's own bytes are walked as far as its
 * format puts what a header holds, and no pixel is decoded. `head` is the file's first bytes, as its kind was told
 * from. A header that does not fit its file is refused as `invalid_argument`, naming what is wrong.
 */
export async function readPicture<K extends PictureKind>(
  kind: K,
  head: Uint8Array,
  source: ByteSource,
  how: PictureRead,
): Promise<PictureHeaders[K]>
export async function readPicture(
  kind: PictureKind,
  head: Uint8Array,
  source: ByteSource,
  how: PictureRead,
): Promise<PictureHeaders[PictureKind]> {
  if (how.signal?.aborted) throw abortError(how.signal)
  try {
    switch (kind) {
      case "png":
        return await readPng(source, how.signal)
      case "jpeg":
        return await readJpeg(source, how.signal)
      case "gif":
        return await readGif(source, how.signal)
      case "webp":
        return await readWebp(head, source, how.signal)
      case "ico":
        return await readIco(head, source, how.limit, how.signal)
      case "svg":
        return readSvg(head, source)
    }
  } catch (error) {
    if (error instanceof PictureError) throw unfitting(kind, error.message)
    if (error instanceof EndOfFile) throw unfitting(kind, "The file ends inside its header.")
    throw error
  }
}
