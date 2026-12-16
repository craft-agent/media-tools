import { isToolError, type ErrorCode } from "../../errors"
import type { JudgedFile } from "../../judged"
import type { Programs } from "../../programs/call"
import type { ProgramName } from "../../programs/names"
import type { NotRunReason } from "../../programs/not-run"
import { runProgram } from "../../programs/run"
import { messagesOf, programNotRun, ranOutOfTime, type TimeLimit } from "../../result"
import { DEMUXER_OF, type DemuxedKind, type PictureKind } from "../kinds"
import { headerOf, type Header } from "./header"
import { parseSaid } from "./said"

/** A kind whose header ffprobe reads: a video or a sound. A picture's is read by the package itself. */
export type ContainerKind = Exclude<DemuxedKind, PictureKind>

/** What ffprobe is asked to show of a file: its container and every stream, as JSON. */
const SHOW = ["-show_format", "-show_streams", "-of", "json"]

/** The program that reads a header. */
const PROGRAM = "ffprobe" satisfies ProgramName

/** The failures of a run that say the program gave no header; any other is a fault of the call, and is thrown. */
const RUN_FAILURES: readonly ErrorCode[] = ["not_found", "forbidden", "upstream_error"]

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

/**
 * What came of reading a header through ffprobe: the header, or why there is none, and in either case what the
 * program said of the file on its error output.
 */
export type ContainerRead = { header?: Header; reported: string[]; failed?: HeaderFailed; notRun?: HeaderNotRun }

/** How a header is read: by which programs, with how many streams listed, and within which time. */
export type ContainerHow = { programs: Programs; limit: number; time: TimeLimit }

function outOfTime(time: TimeLimit): ContainerRead {
  const detail = `The call's time of ${time.seconds} seconds passed before ffprobe had read the header.`
  return { reported: [], notRun: { what: "container", reason: "time_limit", program: PROGRAM, detail } }
}

function failed(reason: HeaderFailed["reason"], detail: string, reported: string[] = []): ContainerRead {
  return { reported, failed: { what: "container", reason, program: PROGRAM, detail } }
}

/**
 * Reads the header of a video or of a sound file through ffprobe, told the demuxer of the file's kind. A program
 * that is missing, whose build lacks the demuxer or that had no time left is `notRun`; one that ran and gave no
 * header is `failed`. Neither throws: the caller still gives what it read itself. Its exit says little, since
 * ffprobe ends with 0 for a file that is cut short, so what it printed on its error output is carried. A call
 * that was cancelled throws its cancellation.
 */
export async function readContainer(file: JudgedFile, kind: ContainerKind, how: ContainerHow): Promise<ContainerRead> {
  how.time.live()
  if (how.time.passed()) return outOfTime(how.time)
  let ran: Awaited<ReturnType<typeof runProgram>>
  try {
    ran = await runProgram(how.programs, {
      need: { program: PROGRAM },
      inputs: [{ file, demuxer: DEMUXER_OF[kind] }],
      rest: SHOW,
      timeoutMs: Math.max(1, how.time.left()),
    })
  } catch (error) {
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
  const header = said && headerOf(said, file.size, how.limit)
  if (header === undefined) return failed("unreadable_output", "ffprobe printed no header that can be read.", reported)
  return { header, reported }
}
