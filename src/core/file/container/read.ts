import { isToolError, type ErrorCode } from "../../errors"
import type { JudgedFile } from "../../judged"
import type { Programs } from "../../programs/call"
import type { ProgramName } from "../../programs/names"
import type { NotRunReason } from "../../programs/not-run"
import { runProgram, type Demuxer } from "../../programs/run"
import { messagesOf, programNotRun, ranOutOfTime, type TimeLimit } from "../../result"
import { DEMUXER_OF, type DemuxedKind, type PictureKind } from "../kinds"
import { headerOf, type Header } from "./header"
import { parseSaid, type Said } from "./said"

/** A kind whose header ffprobe reads: a video or a sound. A picture's is read by the package itself. */
export type ContainerKind = Exclude<DemuxedKind, PictureKind>

/** What ffprobe is asked to show of a file: its container and every stream, as JSON. */
const SHOW = ["-show_format", "-show_streams", "-of", "json"]

/** The program that reads a header. */
const PROGRAM = "ffprobe" satisfies ProgramName

/**
 * The failures of a run that say the program gave nothing; any other is a fault of the call, and is thrown. A
 * read that runs another program goes by the same ones.
 */
export const RUN_FAILURES: readonly ErrorCode[] = ["not_found", "forbidden", "upstream_error"]

/** What ffprobe printed that holds no header a reader can take. */
const NO_HEADER = "ffprobe printed no header that can be read."

/** A header read that was not tried, as a result lists it under `not_run`. */
export type HeaderNotRun = {
  what: "container"
  reason: NotRunReason["reason"] | "time_limit"
  program: ProgramName
  lacks?: string[]
  detail: string
}

/** A header read that was tried and failed, as a result lists it under `failed`. */
export type HeaderFailed = {
  what: "container"
  reason: "program_failed" | "unreadable_output"
  program: ProgramName
  detail: string
}

/** What came of a run of ffprobe beside what it printed: what it said of the file, and why it gave nothing. */
type Outcome = { reported: string[]; failed?: HeaderFailed; notRun?: HeaderNotRun }

/** What ffprobe printed for a file, as its sections, or why there is none. */
export type SaidRead = Outcome & { said?: Said }

/**
 * What came of reading a header through ffprobe: the header, or why there is none, and in either case what the
 * program said of the file on its error output.
 */
export type ContainerRead = Outcome & { header?: Header }

/** How ffprobe is asked: by which programs, and within which time. */
export type HeaderHow = { programs: Programs; time: TimeLimit }

/** How a header is read: by which programs, with how many streams listed, and within which time. */
export type ContainerHow = HeaderHow & { limit: number }

function outOfTime(time: TimeLimit): Outcome {
  const detail = `The call's time of ${time.seconds} seconds passed before ffprobe had read the header.`
  return { reported: [], notRun: { what: "container", reason: "time_limit", program: PROGRAM, detail } }
}

function failed(reason: HeaderFailed["reason"], detail: string, reported: string[] = []): Outcome {
  return { reported, failed: { what: "container", reason, program: PROGRAM, detail } }
}

/**
 * Asks ffprobe what a file's header says, told the demuxer the package chose from the file's bytes. A program
 * that is missing, whose build lacks the demuxer or that had no time left is `notRun`; one that ran and printed
 * no sections is `failed`. Neither throws: the caller still gives what it read itself. Its exit says little,
 * since ffprobe ends with 0 for a file that is cut short, so what it printed on its error output is carried. A
 * call that was cancelled throws its cancellation.
 */
export async function askHeader(file: JudgedFile, demuxer: Demuxer, how: HeaderHow): Promise<SaidRead> {
  how.time.live()
  if (how.time.passed()) return outOfTime(how.time)
  let ran: Awaited<ReturnType<typeof runProgram>>
  try {
    ran = await runProgram(how.programs, {
      need: { program: PROGRAM },
      inputs: [{ file, demuxer }],
      rest: SHOW,
      timeoutMs: Math.max(1, how.time.left()),
    })
  } catch (error) {
    // A call that was cancelled ends as one, whatever else failed with it.
    how.time.live()
    if (ranOutOfTime(error, how.time)) return outOfTime(how.time)
    if (isToolError(error) && RUN_FAILURES.includes(error.code)) return failed("program_failed", error.message)
    throw error
  }
  if (!ran.ran) return { reported: [], notRun: programNotRun("container", ran.why) }
  const { code, signal, stdout, stderr } = ran.result
  const reported = messagesOf(stderr)
  if (signal !== undefined) return failed("program_failed", `ffprobe was stopped by ${signal}.`, reported)
  if (code !== 0) return failed("program_failed", `ffprobe ended with exit ${code}.`, reported)
  const said = parseSaid(stdout)
  return said === undefined ? failed("unreadable_output", NO_HEADER, reported) : { said, reported }
}

/** The failure of a read whose program printed sections that hold no header: its streams are not numbered. */
export function noHeader(reported: string[]): Outcome {
  return failed("unreadable_output", NO_HEADER, reported)
}

/**
 * Reads the header of a video or of a sound file through ffprobe, told the demuxer of the file's kind: the
 * container, and the first streams of as many as there are.
 */
export async function readContainer(file: JudgedFile, kind: ContainerKind, how: ContainerHow): Promise<ContainerRead> {
  const { said, ...outcome } = await askHeader(file, DEMUXER_OF[kind], how)
  if (said === undefined) return outcome
  const header = headerOf(said, file.size, how.limit)
  return header === undefined ? noHeader(outcome.reported) : { header, reported: outcome.reported }
}
