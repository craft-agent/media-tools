import { ToolError, isToolError } from "../../errors"
import { KIND_NAMES } from "../../file/kinds"
import { sourceOfBytes } from "../../file/source"
import { readHead, tellKind } from "../../file/tell"
import type { JudgedFile } from "../../judged"
import { MAX_WEBP_SIDE, encodePicture, type Encode, type EncodedFormat, type EncodedPicture } from "../../pixels/encode"
import type { FrameHow } from "../../pixels/frame"
import { written } from "../../pixels/limits"
import { fastest } from "../../pixels/png/compress"
import { ALPHA, BLUE, GREEN, RGBA_BYTES, type Rgba } from "../../pixels/rgba"
import { writePng } from "../../pixels/write"
import { DEFAULT_LIMIT, capped, type Cut } from "../../result"
import { withScratch } from "../../scratch"
import type { ToolContext } from "../../tool"
import { measureAlpha } from "../alpha"
import { readImagePixels, type ImagePixelsRead } from "../pixels"
import { goOn } from "./call-time"
import type { Encoding } from "./encoding"
import { given, taken, type GivenRead } from "./given-read"
import { measuredOf, type FileFacts, type Made } from "./measured"
import type { Operation } from "./operations"
import { FILE_REPORTED, type ImageCreateInput } from "./schemas"
import { finestUnder } from "./search"

/** The file ffmpeg writes of a picture: what it cannot hold, its encode, and the read back it is held to. */

/** How a written file was coded, as a result says it. */
type Coding = NonNullable<FileFacts["encoding"]>

/** An encoding ffmpeg carries out. */
type EncodedAs = Exclude<Encoding, { format: "png" }>

/** What of a call its encoded file is made by. */
type Asked = { args: ImageCreateInput; operations: readonly Operation[]; ctx: ToolContext }

/** The pixels one sample of color covers across and down in a JPEG, by how a call asks it to hold its color. */
const CHROMA_SPANS = { full: 1, half: 2 } as const

/** Refuses a picture the format cannot hold, before ffmpeg is handed anything. */
function refuseUnheld(pixels: Rgba, format: EncodedFormat): void {
  const { width, height } = pixels
  if (format === "jpeg") {
    const { transparent, partial } = measureAlpha(pixels)
    const count = transparent + partial
    if (count === 0) return
    throw new ToolError(
      "invalid_argument",
      `A JPEG holds no alpha, and ${count} of the picture's pixels are not opaque. \`flatten\` lays every pixel over a color.`,
      { details: { not_opaque: count } },
    )
  }
  if (width <= MAX_WEBP_SIDE && height <= MAX_WEBP_SIDE) return
  throw new ToolError(
    "invalid_argument",
    `A WebP has at most ${written(MAX_WEBP_SIDE)} pixels on a side, and the picture is ${width} by ${height} pixels.`,
    { details: { limit_side: MAX_WEBP_SIDE, width, height } },
  )
}

/**
 * The value or the range a lossy encoding gives of its scale, the encode of one value of it, and what a result says
 * of a value and of one that was tried.
 */
function scaleOf(encoding: Exclude<EncodedAs, { lossless: true }>): {
  value: number | { coarsest: number; finest: number }
  encodeAt(value: number): Encode
  said(value: number): Coding
  tried(value: number, size_bytes: number): NonNullable<Coding["tried"]>[number]
} {
  if (encoding.format === "webp") {
    return {
      value:
        "quality" in encoding ? encoding.quality : { coarsest: encoding.quality_min, finest: encoding.quality_max },
      encodeAt: (quality) => ({ format: "webp", quality }),
      said: (quality) => ({ quality }),
      tried: (quality, size_bytes) => ({ quality, size_bytes }),
    }
  }
  const { chroma } = encoding
  return {
    value:
      "quantizer" in encoding
        ? encoding.quantizer
        : { coarsest: encoding.quantizer_max, finest: encoding.quantizer_min },
    encodeAt: (quantizer) => ({ format: "jpeg", quantizer, chroma }),
    said: (quantizer) => ({ quantizer, chroma }),
    tried: (quantizer, size_bytes) => ({ quantizer, size_bytes }),
  }
}

/**
 * The file ffmpeg writes of the scratch PNG, in one run for a value and in one run a value for a range, which is
 * searched under `cap`: with what the run that wrote the file taken reported. The call is looked at before each run.
 */
async function coded(
  png: JudgedFile,
  encoding: EncodedAs,
  cap: number | undefined,
  how: FrameHow,
): Promise<EncodedPicture & { said: Coding }> {
  const run = (encode: Encode) => {
    goOn(how.time)
    return encodePicture(png, encode, how)
  }
  if ("lossless" in encoding) return { ...(await run(encoding)), said: { lossless: true } }
  const { value, encodeAt, said, tried } = scaleOf(encoding)
  if (typeof value === "number") return { ...(await run(encodeAt(value))), said: said(value) }
  // A range is refused without a cap before anything is opened.
  const search = await finestUnder(value, cap!, async (one) => {
    const file = await run(encodeAt(one))
    return { size: file.bytes.length, file }
  })
  return {
    ...search.taken.file,
    said: { ...said(search.taken.value), tried: search.tried.map((one) => tried(one.value, one.size)) },
  }
}

/** The failure of a file ffmpeg wrote that is not kept, by what is wrong with it. */
function unkept(wrong: string): ToolError {
  return new ToolError("upstream_error", `${wrong}, so nothing was kept.`, {
    details: { reason: "unreadable_output", program: "ffmpeg" },
  })
}

/**
 * The read of the file ffmpeg wrote of a picture, as the image read reads a file of its kind. A file that is not of
 * the format and the size asked for, or whose pixels are not given, fails the call.
 */
async function readBack(
  bytes: Uint8Array,
  file: JudgedFile,
  format: EncodedFormat,
  { width, height }: Rgba,
  how: FrameHow,
): Promise<GivenRead> {
  const other = () => unkept(`ffmpeg wrote a file that is no ${KIND_NAMES[format]} of ${width} by ${height} pixels`)
  let read: ImagePixelsRead
  try {
    const source = sourceOfBytes(bytes)
    const head = await readHead(source)
    if ((await tellKind(source, head)) !== format) throw other()
    read = await readImagePixels(file, format, head, source, how)
  } catch (error) {
    // Bytes that fit no kind, and a header that does not fit them or gives a picture past the limits of an image.
    throw isToolError(error) && error.code === "invalid_argument" ? other() : error
  }
  if (read.size !== undefined && (read.size.width !== width || read.size.height !== height)) throw other()
  return given(read, "The written file's pixels could not be read back, so nothing was kept.", how.time)
}

/** Whether a picture has the alpha of every pixel of another, and the color of every one of them that shows. */
function sameWhereShown(read: Rgba, picture: Rgba): boolean {
  const { data } = picture
  for (let at = 0; at < data.length; at += RGBA_BYTES) {
    const alpha = data[at + ALPHA]!
    if (read.data[at + ALPHA] !== alpha) return false
    if (alpha === 0) continue
    if (read.data[at] !== data[at]) return false
    if (read.data[at + GREEN] !== data[at + GREEN] || read.data[at + BLUE] !== data[at + BLUE]) return false
  }
  return true
}

/**
 * The file ffmpeg writes of a picture, read back, with what was taken of it. What the format cannot hold is refused
 * first; the picture is handed to ffmpeg as a PNG of the call's scratch, which is gone when this has settled. The
 * lines the programs said of the file past the limit of a list are counted into `counts`.
 */
export async function encodedFile(
  picture: Rgba,
  encoding: EncodedAs,
  { args, operations, ctx }: Asked,
  counts: Cut,
  how: FrameHow,
): Promise<Made> {
  const { format } = encoding
  refuseUnheld(picture, format)
  return withScratch(ctx, async (scratch) => {
    const png = await scratch.put((await writePng(picture, how.time.signal, fastest)).bytes)
    const { bytes, said, reported } = await coded(png, encoding, args.max_size_bytes, how)
    const read = await readBack(bytes, await scratch.put(bytes), format, picture, how)
    const pixels = taken(read)
    if ("lossless" in encoding && !sameWhereShown(pixels, picture)) {
      throw unkept("The WebP that ffmpeg wrote without loss reads back as other pixels")
    }
    if (encoding.format === "jpeg") {
      const span = CHROMA_SPANS[encoding.chroma]
      if (read.how.color?.across !== span || read.how.color.down !== span) {
        throw unkept("The JPEG that ffmpeg wrote holds its color at another resolution than the call asked for")
      }
    }
    const facts: FileFacts = {
      kind: format,
      width: pixels.width,
      height: pixels.height,
      pixels: read.how,
      ...measuredOf(pixels, operations, counts),
      encoding: said,
      reported: capped([...reported, ...read.reported], DEFAULT_LIMIT, FILE_REPORTED, counts),
    }
    return { bytes, facts }
  })
}
