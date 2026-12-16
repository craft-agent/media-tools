import { DECODE_NEED } from "../programs/report"
import type { Demuxer } from "../programs/run"
import { CALL_TIMEOUT_MS, MAX_NOT_DONE, capped, programNotRun, ranOutOfTime, type TimeLimit } from "../result"
import type { ToolContext } from "../tool"
import { askHeader, noHeader } from "./container/read"
import { decodedOf } from "./decode/counted"
import { decodeStreams, outOfTime, type Decoding } from "./decode/run"
import { streamsToDecode } from "./decode/streams"
import { ANIMATED_PNG_DEMUXER, DEMUXER_OF, isPicture } from "./kinds"
import { fitted, readOpened, type Opened, type Reading } from "./opened"
import { DECODE_NOTE, type FileFailed, type FileNotRun, type FileReadInput, type FileReadOutput } from "./schemas"

/** Why a file, or what it holds, is not decoded. */
const DRAWN = "An SVG holds no frame to decode: it has no pixels until it is drawn, and a decode draws nothing."
const NO_STREAM = "The file holds no video and no sound stream, and a decode reads no other."

/** What came of a decode beside what every result holds. */
type Parts = {
  /** How many streams the file holds, where ffprobe read its header. */
  streamCount?: number
  decoding?: Decoding
  reported: string[]
  failed: FileFailed[]
  notRun: FileNotRun[]
}

function nothing(detail: string): Parts {
  return { reported: [], failed: [], notRun: [{ what: "decode", reason: "nothing_to_decode", detail }] }
}

/** A decoding that had no time left before a program was asked anything. */
function late(time: TimeLimit): Parts {
  const detail = `The call's time of ${time.seconds} seconds passed before the decoding was started.`
  return { reported: [], failed: [], notRun: [{ what: "decode", reason: "time_limit", detail }] }
}

/**
 * The demuxer a decode tells ffprobe and ffmpeg for a file: that of its kind, and for a PNG that holds an
 * animation the one that reads the animation's frames, which are the frames the package counted. An animation
 * of one frame is one too: its frame need not be the still picture the other demuxer gives. An SVG has none.
 */
function demuxerOf({ kind, pictured }: Opened): Demuxer | undefined {
  if (kind === "svg") return undefined
  return kind === "png" && pictured?.picture?.animation !== undefined ? ANIMATED_PNG_DEMUXER : DEMUXER_OF[kind]
}

/**
 * Why ffmpeg could not decode a file read through `demuxer` either, where ffprobe could not be asked of it: the
 * program is missing, its build lacks what a decode needs, or the call's time passed before it had said. None
 * where ffmpeg is ready.
 */
async function decoderNotReady(
  demuxer: Demuxer,
  { programs }: Opened,
  time: TimeLimit,
): Promise<FileNotRun | undefined> {
  try {
    const ready = await programs.check({ ...DECODE_NEED, inputProtocols: ["file"], demuxers: [demuxer] })
    return ready.ready ? undefined : programNotRun("decode", ready)
  } catch (error) {
    time.live()
    if (ranOutOfTime(error, time)) return outOfTime(time, false)
    throw error
  }
}

/**
 * Decodes a file that was opened: ffprobe says which streams it holds, and ffmpeg decodes those that are a video
 * or a sound. What cannot be done is listed, never thrown: the result still gives what the package read itself.
 */
async function decodeParts(opened: Opened, { time }: Reading): Promise<Parts> {
  const { file, pictured, programs } = opened
  const demuxer = demuxerOf(opened)
  if (demuxer === undefined) return nothing(DRAWN)
  // A picture whose header was not read in time leaves no time to decode it either, and a PNG no demuxer to tell.
  if (pictured?.notRun !== undefined) return late(time)
  const read = await askHeader(file, demuxer, { programs, time })
  if (read.notRun !== undefined) {
    const notRun: FileNotRun[] = [{ ...read.notRun, what: "decode" }]
    // A person who is told of one missing program is told of the other in the same result.
    const other = read.notRun.reason === "time_limit" ? undefined : await decoderNotReady(demuxer, opened, time)
    return { reported: read.reported, failed: [], notRun: other === undefined ? notRun : [...notRun, other] }
  }
  const streams = read.said === undefined ? undefined : streamsToDecode(read.said, file.size)
  const failed = read.failed ?? (streams === undefined ? noHeader(read.reported).failed : undefined)
  if (streams === undefined || failed !== undefined) {
    return { reported: read.reported, failed: failed === undefined ? [] : [{ ...failed, what: "decode" }], notRun: [] }
  }
  if (streams.streams.length === 0) return { ...nothing(NO_STREAM), streamCount: streams.streamCount }
  const decoding = await decodeStreams(file, demuxer, streams.streams, { programs, time })
  return {
    streamCount: streams.streamCount,
    decoding,
    reported: [...read.reported, ...decoding.reported],
    failed: decoding.failed === undefined ? [] : [decoding.failed],
    notRun: decoding.notRun,
  }
}

/** What `decode` gives of a file that was opened, within the call's time. */
async function decodeOpened(opened: Opened, how: Reading): Promise<FileReadOutput> {
  const { kind, pictured, counts, programs } = opened
  const parts = await decodeParts(opened, how)
  const entries = parts.decoding?.counted?.map((one) => decodedOf(one, isPicture(kind)))
  const decoded = entries === undefined ? undefined : capped(entries, how.limit, "decoded", counts)
  const reported = capped(parts.reported, how.limit, "reported", counts)
  const notRun = capped(
    [...(pictured?.notRun === undefined ? [] : [pictured.notRun]), ...parts.notRun],
    MAX_NOT_DONE,
    "not_run",
    counts,
  )
  const result: FileReadOutput = {
    ...opened.start,
    ...(parts.streamCount === undefined ? {} : { stream_count: parts.streamCount }),
    ...(decoded === undefined ? {} : { decoded }),
    ...(parts.decoding?.ended === undefined ? {} : { ended: parts.decoding.ended }),
    reported,
    programs: programs.used(),
    failed: parts.failed,
    not_run: notRun,
    cut: counts,
    note: DECODE_NOTE,
  }
  return fitted(
    result,
    [
      { name: "reported", entries: reported, excerpts: true },
      { name: "decoded", entries: decoded ?? [] },
      { name: "not_run", entries: notRun },
      { name: "images", entries: pictured?.picture?.images ?? [] },
    ],
    counts,
  )
}

/**
 * `decode`: what decoding all of a file counts. ffprobe reads which streams the file holds, and ffmpeg decodes
 * each video and each sound stream once, writing a line for each frame, which the package counts. The result
 * gives the frames of a video beside those its header counts, the samples of a sound, when each starts and
 * ends, how a video's frames are spaced, how the decoding ended and what the programs said of the file. It is
 * held by the call's time, which runs from before the file is opened, and gives what it counted up to there.
 */
export function decodeFile(
  args: FileReadInput,
  ctx: ToolContext,
  timeoutMs = CALL_TIMEOUT_MS,
): Promise<FileReadOutput> {
  return readOpened(args, ctx, timeoutMs, decodeOpened)
}
