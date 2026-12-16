import { ToolError, isToolError } from "../../errors"
import type { JudgedFile } from "../../judged"
import type { NotReady, Programs } from "../../programs/call"
import type { ProgramName } from "../../programs/names"
import { ALTERNATIVE } from "../../programs/needs"
import { DECODE_NEED, SYNC_OPTIONS } from "../../programs/report"
import { THREADS, runProgram, type Demuxer } from "../../programs/run"
import { messagesOf, programNotRun, ranOutOfTime, type TimeLimit } from "../../result"
import { RUN_FAILURES } from "../container/read"
import type { DecodeEnd, FileFailed, FileNotRun } from "../schemas"
import type { Counted } from "./counted"
import { UnreadableLines, countLines } from "./lines"
import type { DecodeStream } from "./streams"

/**
 * The run of ffmpeg that decodes a file's streams and writes one line for each frame. Every stream is named by
 * its place in the file, and decoded once: as it is stored, with no turn the file asks for; with its timestamps
 * as the file gives them; with the program's frame sync off, so that no frame is dropped, repeated or given
 * another time; and, for a video, in the stream's own time base. A frame's time is then the one the file stores.
 * Left to itself ffmpeg takes the time the file starts at off every timestamp, and writes a video's lines in the
 * time of its nominal frame rate, which moves every frame that is not on that grid.
 */

/** The program that decodes. */
const PROGRAM = "ffmpeg" satisfies ProgramName

/**
 * The most bytes of lines a decode may print: a line is under a hundred, so this is some ten million frames.
 * Nothing of them is kept, so the bound holds no memory: it stops a program that prints without end before the
 * call's time does.
 */
const MAX_LINE_BYTES = 1_073_741_824

/** What the option is told: every frame goes on as it came, with its own timestamp. */
const SYNC_OFF = "passthrough"

/** What ffmpeg wrote that is not the whole of its lines, though it ended well. */
const NOT_WHOLE = "ffmpeg ended well without the lines of each stream it was handed, or in the middle of one."

/**
 * A decoding, or the decoding of one stream, that was not tried, as a result lists it under `not_run`. Its
 * `index` is the stream that was not decoded, by its place in the file; without it, the whole decoding.
 */
export type DecodeNotRun = FileNotRun & { what: "decode" }

/** A decoding that was tried and failed, as a result lists it under `failed`. */
export type DecodeFailed = FileFailed & { what: "decode"; program: ProgramName }

/** What came of decoding a file's streams. */
export type Decoding = {
  /** How the decoding ended; none where ffmpeg was not started. */
  ended?: DecodeEnd
  /** The streams ffmpeg was handed, in the file's order; none where it was not started. */
  counted?: Counted[]
  /** What ffmpeg said of the file on its error output. */
  reported: string[]
  failed?: DecodeFailed
  notRun: DecodeNotRun[]
}

/** How a decoding is run: by which programs, and within which time. */
export type DecodeHow = { programs: Programs; time: TimeLimit }

/** A sentence on a stream the header names no codec for. */
function unnamed(stream: DecodeStream): DecodeNotRun {
  return {
    what: "decode",
    index: stream.index,
    reason: "build_lacks",
    program: PROGRAM,
    detail: "ffprobe names no codec for the stream, so there is no decoder this build could be asked for.",
  }
}

/**
 * The option this build turns its frame sync off by, the newer name where it takes both; or why it has none:
 * the program is missing, or its build takes neither name.
 */
async function syncOption(programs: Programs): Promise<{ name: string } | NotReady> {
  const either = await programs.check({ program: PROGRAM, options: [SYNC_OPTIONS.join(ALTERNATIVE)] })
  if (!either.ready) return either
  for (const name of SYNC_OPTIONS) {
    if ((await programs.check({ program: PROGRAM, options: [name] })).ready) return { name }
  }
  // A build that holds one of the names holds one of them still: each list is asked for once in a call.
  throw new ToolError("internal_error", "A build that takes one of two options takes neither.")
}

/** What a run is planned with: the name of the option that turns the frame sync off, and the streams to hand over. */
type Plan = { sync: string; streams: DecodeStream[]; notRun: DecodeNotRun[] }

/**
 * Plans the run by what the build says of itself: the option it turns its frame sync off by, and which of the
 * streams it decodes, by the codec the header names for each. A stream it does not decode is listed with the
 * codec the build lacks. Where the program cannot be asked, or takes no such option, there is no run to plan,
 * and what is listed is the whole decoding.
 */
async function plan(streams: readonly DecodeStream[], programs: Programs): Promise<Plan | DecodeNotRun[]> {
  const sync = await syncOption(programs)
  if (!("name" in sync)) return [programNotRun("decode", sync)]
  const kept: DecodeStream[] = []
  const notRun: DecodeNotRun[] = []
  for (const stream of streams) {
    if (stream.codec === undefined) {
      notRun.push(unnamed(stream))
      continue
    }
    const ready = await programs.check({ program: PROGRAM, decodedCodecs: [stream.codec] })
    if (ready.ready) kept.push(stream)
    else if (ready.reason === "build_lacks") notRun.push({ index: stream.index, ...programNotRun("decode", ready) })
    else return [programNotRun("decode", ready)]
  }
  return { sync: sync.name, streams: kept, notRun }
}

/**
 * What ffmpeg is told after its input: each stream by its place in the file, the frame sync off, each video in
 * its own time base, the bound on the threads that encode, raw pictures and samples of 16 bits, and a line for
 * each frame on its standard output. A time base is named for the place a stream has among those handed over,
 * which is not its place in the file once a stream before it was left out.
 */
function outputArguments(streams: readonly DecodeStream[], sync: string): string[] {
  const maps = streams.flatMap(({ index }) => ["-map", `0:${index}`])
  const bases = streams.flatMap(({ timeBase }, place) =>
    timeBase === undefined ? [] : [`-enc_time_base:${place}`, `${timeBase.num}:${timeBase.den}`],
  )
  const lines = ["-threads", String(THREADS), "-c:v", "rawvideo", "-c:a", "pcm_s16le", "-f", "framecrc", "-"]
  return [...maps, `-${sync}`, SYNC_OFF, ...bases, ...lines]
}

/** A decoding the call's time ran out on: before ffmpeg was started on the file, or while it decoded. */
export function outOfTime(time: TimeLimit, started: boolean): DecodeNotRun {
  const detail = started
    ? `The call's time of ${time.seconds} seconds passed before ffmpeg had decoded the file to its end. What was counted is what it had decoded by then, and what it had said by then is not carried.`
    : `The call's time of ${time.seconds} seconds passed before ffmpeg was started.`
  return { what: "decode", reason: "time_limit", program: PROGRAM, detail }
}

/**
 * Decodes the video and the sound streams of a file through ffmpeg, told the demuxer the package chose from the
 * file's bytes, and counts the lines it writes. A stream whose codec the build does not decode is not handed to
 * it, and is listed; so is the whole decoding where the program is missing, its build lacks what the run needs
 * or no time is left. A decoding that was started says how it `ended`, and gives what was counted up to there
 * however it ended. Nothing here throws for a program that failed; a call that was cancelled throws its
 * cancellation.
 */
export async function decodeStreams(
  file: JudgedFile,
  demuxer: Demuxer,
  streams: readonly DecodeStream[],
  how: DecodeHow,
): Promise<Decoding> {
  const { programs, time } = how
  const notStarted = (notRun: DecodeNotRun[]): Decoding => ({ reported: [], notRun })
  time.live()
  if (time.passed()) return notStarted([outOfTime(time, false)])
  let planned: Plan | DecodeNotRun[]
  try {
    planned = await plan(streams, programs)
  } catch (error) {
    time.live()
    if (ranOutOfTime(error, time)) return notStarted([outOfTime(time, false)])
    throw error
  }
  if (Array.isArray(planned)) return notStarted(planned)
  if (planned.streams.length === 0) return notStarted(planned.notRun)

  const listed = planned.notRun
  const lines = countLines(planned.streams.length, MAX_LINE_BYTES)
  const counted = planned.streams.map((stream, place) => ({ stream, tally: lines.tallies[place]! }))
  // What kept the whole decoding from its end comes before the streams that were left out of it: a list that is
  // cut loses its last entries.
  const done = (more: Omit<Decoding, "counted" | "notRun"> & { notRun?: DecodeNotRun }): Decoding => ({
    counted,
    ...more,
    notRun: [...(more.notRun === undefined ? [] : [more.notRun]), ...listed],
  })
  const failed = (reason: DecodeFailed["reason"], detail: string, reported: string[] = []): Decoding =>
    done({ ended: "failed", reported, failed: { what: "decode", reason, program: PROGRAM, detail } })
  let starting = false
  let ran: Awaited<ReturnType<typeof runProgram>>
  try {
    ran = await runProgram(programs, {
      need: DECODE_NEED,
      options: ["-copyts"],
      inputs: [{ file, demuxer, options: ["-noautorotate"] }],
      rest: outputArguments(planned.streams, planned.sync),
      bytes: lines.sink,
      timeoutMs: Math.max(1, time.left()),
      starting: () => void (starting = true),
    })
  } catch (error) {
    // A call that was cancelled ends as one, whatever else failed with it.
    time.live()
    if (ranOutOfTime(error, time)) {
      if (!starting) return notStarted([outOfTime(time, false), ...listed])
      return done({ ended: "time_limit", reported: [], notRun: outOfTime(time, true) })
    }
    if (error instanceof UnreadableLines) return failed("unreadable_output", error.message)
    if (!isToolError(error) || !RUN_FAILURES.includes(error.code)) throw error
    // A program that was found and could not be started decoded nothing: there is nothing counted to give.
    if (error.code !== "upstream_error") {
      const detail = error.message
      return {
        reported: [],
        failed: { what: "decode", reason: "program_failed", program: PROGRAM, detail },
        notRun: listed,
      }
    }
    return failed("program_failed", error.message)
  }
  if (!ran.ran) return notStarted([programNotRun("decode", ran.why), ...listed])
  const { code, signal, stderr } = ran.result
  const reported = messagesOf(stderr)
  if (signal !== undefined) return failed("program_failed", `ffmpeg was stopped by ${signal}.`, reported)
  if (code !== 0) return failed("program_failed", `ffmpeg ended with exit ${code}.`, reported)
  // A program that ended well wrote the lines above the frames for every stream, and its last line to the end.
  if (!lines.whole()) return failed("unreadable_output", NOT_WHOLE, reported)
  return done({ ended: "end_of_file", reported })
}
