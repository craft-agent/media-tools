import { Buffer } from "node:buffer"
import { ToolError, isToolError } from "../errors"
import type { ByteSink } from "../exec"
import { RUN_FAILURES } from "../file/container/read"
import { DEMUXER_OF } from "../file/kinds"
import type { JudgedFile } from "../judged"
import type { ProgramName } from "../programs/names"
import type { Need } from "../programs/needs"
import { refusalOf } from "../programs/not-run"
import { JPEG_NEED, WEBP_NEED } from "../programs/report"
import { THREADS, needOf, runProgram } from "../programs/run"
import { messagesOf, ranOutOfTime, reportedDetails } from "../result"
import type { FrameHow } from "./frame"
import { MAX_IMAGE_BYTES, written } from "./limits"

/**
 * A picture written in a format the package does not write itself: ffmpeg encodes the PNG it is handed, and the
 * file it writes is taken from its standard output.
 */

/** The formats a picture is written in by ffmpeg, by the kind of file each gives. */
export const ENCODED_FORMATS = ["webp", "jpeg"] as const

export type EncodedFormat = (typeof ENCODED_FORMATS)[number]

/** How a JPEG holds its color: at full resolution, or at half along both axes. */
export const CHROMAS = ["full", "half"] as const

export type Chroma = (typeof CHROMAS)[number]

/** One encode: a WebP without loss or at a quality, or a JPEG at a quantizer with its color as said. */
export type Encode =
  | { format: "webp"; lossless: true }
  | { format: "webp"; quality: number }
  | { format: "jpeg"; quantizer: number; chroma: Chroma }

/** What one encode gave: the bytes of the file, and what ffmpeg said on its error output as it wrote them. */
export type EncodedPicture = { bytes: Uint8Array; reported: string[] }

/** The most pixels a WebP has on a side. */
export const MAX_WEBP_SIDE = 16_383

/** The program that encodes. */
const ENCODER = "ffmpeg" satisfies ProgramName

/** What the run that writes each format needs of a build beside its input. */
const FORMAT_NEEDS = { webp: WEBP_NEED, jpeg: JPEG_NEED } as const

/** The demuxer of the one input, which is a PNG. */
const INPUT_DEMUXER = DEMUXER_OF.png

/** The one frame that is written. */
const ONE_FRAME = ["-frames:v", "1"]

/** The encoder of a WebP, handed red, green, blue and alpha. */
const WEBP_CODER = ["-c:v", "libwebp", "-pix_fmt", "bgra"]

/** A WebP without loss, at the effort libwebp calls quality 75. */
const WEBP_LOSSLESS = ["-lossless", "1", "-quality", "75"]

/** The effort libwebp gives a file by default, its method 4. */
const WEBP_EFFORT = ["-compression_level", "4"]

/** The encoder of a JPEG. */
const JPEG_CODER = ["-c:v", "mjpeg"]

/** The layout a JPEG is encoded from, by how it holds its color. */
const JPEG_LAYOUTS: Readonly<Record<Chroma, string>> = { full: "yuvj444p", half: "yuvj420p" }

/** What every encode is held to: a bound on its threads, and nothing of the run or of the build in the file. */
const BOUNDED_AND_PLAIN = ["-threads", String(THREADS), "-bitexact"]

/** The muxer of each format. */
const MUXERS: Readonly<Record<EncodedFormat, string>> = { webp: "webp", jpeg: "mjpeg" }

/** The sentence a failure of an encode ends in. */
const NOTHING_WRITTEN = "so no file was written."

/** What the sink throws when ffmpeg writes past the bytes an image file has: the run is stopped there. */
class PastBound extends Error {}

/** The options that say how a picture is coded. */
function codingOf(encode: Encode): string[] {
  if (encode.format === "jpeg") {
    return [...JPEG_CODER, "-pix_fmt", JPEG_LAYOUTS[encode.chroma], "-q:v", String(encode.quantizer)]
  }
  const kept = "lossless" in encode ? WEBP_LOSSLESS : ["-lossless", "0", "-quality", String(encode.quality)]
  return [...WEBP_CODER, ...kept, ...WEBP_EFFORT]
}

/** The failure of an encode: ffmpeg ended badly, or wrote no file that is one. `lines` are what the run said. */
function failed(
  reason: "program_failed" | "unreadable_output",
  said: string,
  lines: readonly string[] = [],
): ToolError {
  return new ToolError("upstream_error", said, { details: { reason, program: ENCODER, ...reportedDetails(lines) } })
}

/** What the run that writes a format needs of a build of ffmpeg, with what its one input, a PNG, needs. */
export function encodeNeed(format: EncodedFormat): Need {
  return needOf(FORMAT_NEEDS[format], [INPUT_DEMUXER])
}

/**
 * Writes the PNG `png`, a file of the call's scratch, as `encode` says, in one run of ffmpeg, and gives the bytes
 * with what that run reported. A program that is missing or lacks what the run needs is `not_found`, and a run that
 * fails or writes nothing is `upstream_error`. A call that was cancelled throws its cancellation, and one whose time
 * passed throws what the run threw, for the caller to word.
 */
export async function encodePicture(png: JudgedFile, encode: Encode, how: FrameHow): Promise<EncodedPicture> {
  const { programs, time } = how
  time.live()
  const parts: Uint8Array[] = []
  let filled = 0
  const sink: ByteSink = {
    // The sink keeps the file's bound itself: the runner stops a run by a bound in bytes on what it prints on its
    // error output too, and a file that is too long is not to be told as that.
    max: Number.MAX_SAFE_INTEGER,
    take(chunk) {
      filled += chunk.length
      if (filled > MAX_IMAGE_BYTES) throw new PastBound()
      parts.push(chunk)
    },
  }
  let ran: Awaited<ReturnType<typeof runProgram>>
  try {
    ran = await runProgram(programs, {
      need: FORMAT_NEEDS[encode.format],
      inputs: [{ file: png, demuxer: INPUT_DEMUXER }],
      rest: [...ONE_FRAME, ...codingOf(encode), ...BOUNDED_AND_PLAIN, "-f", MUXERS[encode.format], "-"],
      bytes: sink,
      timeoutMs: Math.max(1, time.left()),
    })
  } catch (error) {
    // A call that was cancelled ends as one, whatever else failed with it.
    time.live()
    if (ranOutOfTime(error, time)) throw error
    if (error instanceof PastBound) {
      const bound = `the ${written(MAX_IMAGE_BYTES)} bytes the file of an image may take`
      throw failed("unreadable_output", `ffmpeg wrote more than ${bound}, ${NOTHING_WRITTEN}`)
    }
    if (!isToolError(error) || !RUN_FAILURES.includes(error.code)) throw error
    throw failed("program_failed", `${error.message} No file was written.`)
  }
  // A call that was cancelled while the run was put away ends as one, whatever the run came to.
  time.live()
  if (!ran.ran) throw refusalOf(ran.why)
  const { code, signal, stderr } = ran.result
  const reported = messagesOf(stderr)
  if (signal !== undefined) {
    throw failed("program_failed", `ffmpeg was stopped by ${signal}, ${NOTHING_WRITTEN}`, reported)
  }
  if (code !== 0) throw failed("program_failed", `ffmpeg ended with exit ${code}, ${NOTHING_WRITTEN}`, reported)
  if (filled === 0) throw failed("unreadable_output", `ffmpeg wrote nothing, ${NOTHING_WRITTEN}`, reported)
  return { bytes: Buffer.concat(parts), reported }
}
