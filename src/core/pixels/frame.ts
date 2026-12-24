import { ToolError, isToolError } from "../errors"
import type { ByteSink } from "../exec"
import { RUN_FAILURES, askHeader, type HeaderNotRun } from "../file/container/read"
import { positive, word, type Said } from "../file/container/said"
import { DEMUXER_OF } from "../file/kinds"
import type { JudgedFile } from "../judged"
import type { Programs } from "../programs/call"
import type { ProgramName } from "../programs/names"
import type { Need } from "../programs/needs"
import { notRunOf } from "../programs/not-run"
import { FRAME_CODECS, FRAME_NEED } from "../programs/report"
import { THREADS, needOf, runProgram, type Demuxer } from "../programs/run"
import { messagesOf, ranOutOfTime, type TimeLimit } from "../result"
import { rgbaOf } from "./frame/convert"
import { frameBytes, layoutOf, type FrameLayout, type FrameWords, type LumaColor } from "./frame/layouts"
import { refuseLargeFile, refuseLargePicture } from "./limits"
import type { Rgba } from "./rgba"

/**
 * The pixels of the first frame of a picture the package does not decode itself: ffprobe says how the frame is
 * stored, ffmpeg writes its bytes in exactly that layout, and the package makes RGBA of them.
 */

/** The kinds of picture whose pixels a decoder gives. */
export type FrameKind = "jpeg" | "webp" | "gif"

/** The picture whose frame is read: its kind, and the size its own header gives, as the package read it. */
export type FramePicture = { kind: FrameKind; width: number; height: number }

/** How the pixels of a frame were made of what the decoder gave. */
export type FrameMethod = {
  /** The layout the decoder gave the frame in, by ffprobe's name for it. */
  layout: string
  /**
   * Of a frame stored as luma and color: the pixels one sample of color covers across and down, the range the
   * samples are stored in, and the matrix they became red, green and blue by.
   */
  color?: Pick<LumaColor, "across" | "down" | "range"> & { matrix: "bt601" }
}

/** The pixels of a frame, with how they were made. */
export type FramePixels = Rgba & { method: FrameMethod }

/**
 * A frame that was not read because a program was not run, as a result lists it under `not_run`: what a header
 * read lists, without the name of what was not read, which is the caller's to give.
 */
export type FrameNotRun = Omit<HeaderNotRun, "what">

/**
 * Why a frame that was tried gave no pixels: a program ended badly, wrote what cannot be read, named no picture in
 * the file, gave the picture another size than its own header does, or gave its frame in a layout the package
 * makes no pixels of.
 */
export const FRAME_FAILURES = [
  "program_failed",
  "unreadable_output",
  "no_frame",
  "size_differs",
  "unknown_layout",
] as const

/** A frame that was tried and gave no pixels, as a result lists it under `failed`. */
export type FrameFailed = {
  reason: (typeof FRAME_FAILURES)[number]
  program: ProgramName
  detail: string
}

/** What came of reading a frame: its pixels, or why there are none, and what the programs said of the file. */
export type FrameRead = { pixels?: FramePixels; reported: string[]; failed?: FrameFailed; notRun?: FrameNotRun }

/** How a frame is read: by which programs, and within which time. */
export type FrameHow = { programs: Programs; time: TimeLimit }

/** The program that says how a frame is stored. */
const PROBE = "ffprobe" satisfies ProgramName

/** The program that decodes the frame. */
const DECODER = "ffmpeg" satisfies ProgramName

/** The flag of the run: ffmpeg puts in no conversion of its own, so what it writes is what its decoder gave. */
const NO_CONVERSION = "-noauto_conversion_filters"

/** The flag of the input: the frame is decoded as it is stored, with no turn the file asks for. */
const AS_STORED = "-noautorotate"

/**
 * The option of the input: the decoder stops at what it finds damaged, where it would go on and fill in what it
 * could not decode. A picture that decodes only in part then gives no frame, where its decoder can tell.
 */
const STOP_AT_DAMAGE = ["-err_detect", "explode"]

/** What picks the one frame that is written: the first of the first stream of a picture. */
const FIRST_FRAME = ["-map", "0:v:0", "-frames:v", "1"]

/** How the frame leaves ffmpeg: raw on its standard output, within the bound on the threads that encode. */
const RAW_ON_STDOUT = ["-threads", String(THREADS), "-c:v", "rawvideo", "-f", "rawvideo", "-"]

/** What a file is told that ffprobe gives no frame to read of. */
const NO_PICTURE = "ffprobe names no picture in the file: no stream of it has a size and a layout."

/** What tells that a file was written: how long it is, and when it was last written. */
type Written = { size: bigint; mtimeNs: bigint }

/** A file's length and the time of its last writing, as they are now. */
async function writtenOf(file: JudgedFile): Promise<Written> {
  const { size, mtimeNs } = await file.handle.stat({ bigint: true })
  return { size, mtimeNs }
}

/** The refusal of a file that was written between the two programs that read it. */
function written(): ToolError {
  return new ToolError("stale", "The file was written while the call was reading it.")
}

/** What the sink throws when ffmpeg writes past the bytes one frame takes: the run is stopped there. */
class PastFrame extends Error {}

/** What ffprobe says of the picture whose frame is read. */
type Picture = { width: number; height: number; words: FrameWords; codec?: string }

/** A frame as ffmpeg is asked to write it: its layout by name, its size, and the bytes it takes. */
type Frame = { name: string; width: number; height: number; length: number; codec?: string }

/** What came of the run of ffmpeg: the frame's bytes, or why there are none, and what it said of the file. */
type Decoded = Omit<FrameRead, "pixels"> & { bytes?: Uint8Array }

/** An entry of the header read as this read carries it: without the name of what was not read. */
function unnamed<Entry extends { what: string }>({ what, ...entry }: Entry): Omit<Entry, "what"> {
  return entry
}

/** The first stream of a picture that ffprobe listed, when it has a size and a layout. */
function pictureOf(said: Said): Picture | undefined {
  const stream = said.streams.find((each) => each.codec_type === "video")
  if (stream === undefined) return undefined
  const width = positive(stream.width)
  const height = positive(stream.height)
  const layout = word(stream.pix_fmt)
  if (width === undefined || height === undefined || layout === undefined) return undefined
  const words = {
    layout,
    range: word(stream.color_range),
    matrix: word(stream.color_space),
    siting: word(stream.chroma_location),
  }
  return { width, height, words, codec: word(stream.codec_name) }
}

/** A read that was tried and gave no pixels: why, with what the programs said of the file. */
function failedRead(
  reason: FrameFailed["reason"],
  program: ProgramName,
  detail: string,
  reported: string[] = [],
): Omit<FrameRead, "pixels"> {
  return { reported, failed: { reason, program, detail } }
}

/** A frame that was not decoded, because the call's time had passed. */
function outOfTime(time: TimeLimit): Omit<FrameRead, "pixels"> {
  const detail = `The call's time of ${time.seconds} seconds passed before ffmpeg had decoded the frame.`
  return { reported: [], notRun: { reason: "time_limit", program: DECODER, detail } }
}

/** Runs ffmpeg once to write the first frame of a file in the layout its decoder gives it in. */
async function decodeFrame(
  file: JudgedFile,
  demuxer: Demuxer,
  frame: Frame,
  { programs, time }: FrameHow,
): Promise<Decoded> {
  time.live()
  if (time.passed()) return outOfTime(time)
  const { name, width, height, length, codec } = frame
  const oneFrame = `the ${length} bytes one frame of the layout ${name} takes at ${width} by ${height} pixels`
  const bytes = new Uint8Array(length)
  let filled = 0
  const sink: ByteSink = {
    // The sink keeps the frame's bound itself. The runner stops a run by a bound in bytes on what it prints on
    // its error output too, and a frame that is too long is not to be told as that.
    max: Number.MAX_SAFE_INTEGER,
    take(chunk) {
      if (filled + chunk.length > length) throw new PastFrame()
      bytes.set(chunk, filled)
      filled += chunk.length
    },
  }
  let ran: Awaited<ReturnType<typeof runProgram>>
  try {
    ran = await runProgram(programs, {
      need: codec === undefined ? FRAME_NEED : { ...FRAME_NEED, decodedCodecs: [codec] },
      options: [NO_CONVERSION],
      inputs: [{ file, demuxer, options: [AS_STORED, ...STOP_AT_DAMAGE] }],
      rest: [...FIRST_FRAME, "-pix_fmt", name, ...RAW_ON_STDOUT],
      bytes: sink,
      timeoutMs: Math.max(1, time.left()),
    })
  } catch (error) {
    // A call that was cancelled ends as one, whatever else failed with it.
    time.live()
    if (ranOutOfTime(error, time)) return outOfTime(time)
    if (error instanceof PastFrame) {
      return failedRead("unreadable_output", DECODER, `ffmpeg wrote more than ${oneFrame}.`)
    }
    if (!isToolError(error) || !RUN_FAILURES.includes(error.code)) throw error
    return failedRead("program_failed", DECODER, error.message)
  }
  // A call that was cancelled while the run was put away ends as one, whatever the run came to.
  time.live()
  if (!ran.ran) return { reported: [], notRun: notRunOf(ran.why) }
  const { code, signal, stderr } = ran.result
  const reported = messagesOf(stderr)
  if (signal !== undefined) return failedRead("program_failed", DECODER, `ffmpeg was stopped by ${signal}.`, reported)
  if (code !== 0) return failedRead("program_failed", DECODER, `ffmpeg ended with exit ${code}.`, reported)
  if (filled < length) {
    return failedRead("unreadable_output", DECODER, `ffmpeg ended well with ${filled} of ${oneFrame}.`, reported)
  }
  return { bytes, reported }
}

/** How the pixels of a frame in a layout are made, with its color where the layout is one of luma and color. */
function methodOf(name: string, layout: FrameLayout): FrameMethod {
  if (layout.kind !== "luma_color") return { layout: name }
  const { across, down, range } = layout
  return { layout: name, color: { across, down, range, matrix: "bt601" } }
}

/**
 * What the two runs of a frame's read need of their builds for a file of a kind, as far as it is known before
 * anything is asked of the file: the header's run first, then the frame's, with the decoder of the codec its kind
 * usually holds. The run asks again for the codec ffprobe names once it has read the header, which for a file of
 * another coding of its kind is another.
 */
export function frameNeeds(kind: FrameKind): Need[] {
  const demuxers = [DEMUXER_OF[kind]]
  const frame = { ...FRAME_NEED, decodedCodecs: [FRAME_CODECS[kind]] }
  return [needOf({ program: PROBE }, demuxers), needOf(frame, demuxers)]
}

/**
 * Reads the pixels of the first frame of a JPEG, a WebP or a GIF, as it is stored. A file or a picture that is
 * past the limits of a read is refused, the picture by its own header, before a program reads it. A program
 * that is missing, whose build lacks what the read needs or that had no time left is `notRun`; a read that was
 * tried and gave no pixels is `failed`, as is one whose picture ffprobe gives another size than its header does.
 * Neither throws. A call that was cancelled throws its cancellation, and one whose file is seen to have been
 * written since it was opened, by its length or the time of its last writing, fails as `stale`: what was read
 * of the file before would be laid on what was read of it after.
 */
export async function readFramePixels(file: JudgedFile, picture: FramePicture, how: FrameHow): Promise<FrameRead> {
  refuseLargeFile(file.size)
  refuseLargePicture(picture)
  const demuxer = DEMUXER_OF[picture.kind]
  const before = await writtenOf(file)
  // The picture's own header was read from the file as it was opened: one of another length by now was written
  // since, and what was read of it is of another file.
  if (before.size !== BigInt(file.size)) throw written()
  const { said, reported, failed, notRun } = await askHeader(file, demuxer, how)
  // A call that was cancelled while ffprobe was put away ends as one, whatever ffprobe came to.
  how.time.live()
  if (said === undefined) {
    return {
      reported,
      ...(failed === undefined ? {} : { failed: unnamed(failed) }),
      ...(notRun === undefined ? {} : { notRun: unnamed(notRun) }),
    }
  }
  const probed = pictureOf(said)
  if (probed === undefined) return failedRead("no_frame", PROBE, NO_PICTURE, reported)
  const { width, height, words, codec } = probed
  // The two read one file, so they give one size: where they do not, the frame is no reading of that picture.
  if (width !== picture.width || height !== picture.height) {
    const detail = `ffprobe gives a picture of ${width} by ${height} pixels, and the file's own header one of ${picture.width} by ${picture.height}.`
    return failedRead("size_differs", PROBE, detail, reported)
  }
  const known = layoutOf(words)
  if ("unknown" in known) return failedRead("unknown_layout", PROBE, known.unknown, reported)
  const { layout } = known
  const frame = { name: words.layout, width, height, length: frameBytes(layout, width, height), codec }
  const { bytes, ...outcome } = await decodeFrame(file, demuxer, frame, how)
  const lines = [...reported, ...outcome.reported]
  if (bytes === undefined) return { ...outcome, reported: lines }
  const after = await writtenOf(file)
  how.time.live()
  if (after.size !== before.size || after.mtimeNs !== before.mtimeNs) throw written()
  const data = rgbaOf(bytes, layout, width, height)
  return { pixels: { width, height, data, method: methodOf(words.layout, layout) }, reported: lines }
}
