import { readPicture, type PictureHeaders } from "../file/picture"
import type { Orientation } from "../file/picture/types"
import type { ByteSource } from "../file/source"
import type { JudgedFile } from "../judged"
import { readFramePixels, type FrameHow, type FrameKind, type FramePixels } from "../pixels/frame"
import { readPngPixels } from "../pixels/png"
import type { Rgba } from "../pixels/rgba"
import { ranOutOfTime, type TimeLimit } from "../result"
import type { ImageFailed, ImageKind, ImageNotRun, ImagePixels } from "./schemas"

/** What came of reading the pixels of a picture a call measures. */
export type ImagePixelsRead = {
  /** The picture's size as stored, where its header was read. */
  size?: { width: number; height: number }
  /** The pixels, and how they were read, where they were. */
  pixels?: Rgba
  how?: ImagePixels
  /** The orientation a JPEG's header gives, where its header was read. No other kind's gives one. */
  orientation?: Orientation
  reported: string[]
  failed?: Omit<ImageFailed, "what">
  notRun?: Omit<ImageNotRun, "what">
}

/** A read the call had no time left for, in which the package reads the file itself. */
function outOfTime(time: TimeLimit): ImagePixelsRead {
  const detail = `The call's time of ${time.seconds} seconds passed before the picture's pixels were read.`
  return { reported: [], notRun: { reason: "time_limit", detail } }
}

/**
 * What the package's own reading of a file gives within the call's time, and `undefined` where that time had
 * passed, or passed while it read. A call that was cancelled throws its cancellation.
 */
async function inTime<Read>(time: TimeLimit, read: () => Promise<Read>): Promise<Read | undefined> {
  time.live()
  if (time.passed()) return undefined
  try {
    return await read()
  } catch (error) {
    if (ranOutOfTime(error, time)) return undefined
    throw error
  }
}

/** What a result says of a count of frames: nothing of a file of one. */
function framesOf(frames: number): Pick<ImagePixels, "frames"> {
  return frames > 1 ? { frames } : {}
}

/** The pixels of a PNG, which the package reads itself. */
async function readByPackage(source: ByteSource, time: TimeLimit): Promise<ImagePixelsRead> {
  const read = await inTime(time, () => readPngPixels(source, time.signal))
  if (read === undefined) return outOfTime(time)
  const { width, height, frames, upperByte } = read
  const how: ImagePixels = {
    count: width * height,
    decoded_by: "package",
    frame: "still",
    ...framesOf(frames),
    ...(upperByte ? { upper_byte: true } : {}),
  }
  return { size: { width, height }, pixels: read, how, reported: [] }
}

/**
 * What the header of a picture of each kind says of the pixels of its first frame. Whether its coding loses
 * information: a GIF's never does, a JPEG's does but by the lossless process, and a WebP's where a frame of it is
 * coded with loss. And of a GIF, where its first image lies, where that is not the whole of its screen.
 */
const SAID_BY_HEADER: {
  readonly [K in FrameKind]: (header: PictureHeaders[K]) => Pick<ImagePixels, "first_image" | "lossy">
} = {
  jpeg: ({ process }) => ({ lossy: process !== "lossless" }),
  gif: ({ first_image }) => ({ ...(first_image === undefined ? {} : { first_image }), lossy: false }),
  webp: ({ coding }) => ({ lossy: coding !== "lossless" }),
}

/** What a result says of the pixels of a frame a decoder gave, of a picture with this header. */
function frameHow<K extends FrameKind>(
  kind: K,
  header: PictureHeaders[K],
  { width, height, method }: FramePixels,
): ImagePixels {
  return {
    count: width * height,
    decoded_by: "ffmpeg",
    frame: "first",
    ...framesOf(header.frames),
    layout: method.layout,
    ...(method.color === undefined ? {} : { color: method.color }),
    ...SAID_BY_HEADER[kind](header),
  }
}

/** The pixels of the first frame of a picture whose header the package reads and whose frame ffmpeg decodes. */
async function readByDecoder<K extends FrameKind>(
  file: JudgedFile,
  kind: K,
  head: Uint8Array,
  source: ByteSource,
  how: FrameHow,
): Promise<ImagePixelsRead> {
  const header = await inTime(how.time, () => readPicture(kind, head, source, { limit: 1, signal: how.time.signal }))
  if (header === undefined) return outOfTime(how.time)
  const size = { width: header.width, height: header.height }
  const { pixels, reported, failed, notRun } = await readFramePixels(file, { kind, ...size }, how)
  return {
    size,
    ...("orientation" in header ? { orientation: header.orientation } : {}),
    ...(pixels === undefined ? {} : { pixels, how: frameHow(kind, header, pixels) }),
    reported,
    ...(failed === undefined ? {} : { failed }),
    ...(notRun === undefined ? {} : { notRun }),
  }
}

/**
 * Reads the pixels of a picture of a kind the read measures: a PNG's by the package, and of any other kind those
 * of its first frame as ffmpeg decodes it. A program that is missing or a call that has no time left is `notRun`,
 * and a frame that was tried and not given is `failed`. A file that does not fit itself and a picture past the
 * limits are refused, and a call that was cancelled throws its cancellation. The caller holds the file to the limit
 * on its bytes first: the header of a GIF is every block of it.
 */
export async function readImagePixels(
  file: JudgedFile,
  kind: ImageKind,
  head: Uint8Array,
  source: ByteSource,
  how: FrameHow,
): Promise<ImagePixelsRead> {
  return kind === "png" ? readByPackage(source, how.time) : readByDecoder(file, kind, head, source, how)
}
