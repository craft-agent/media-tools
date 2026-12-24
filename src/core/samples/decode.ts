import { isToolError } from "../errors"
import { RUN_FAILURES } from "../file/container/read"
import type { JudgedFile } from "../judged"
import type { Programs } from "../programs/call"
import type { ProgramName } from "../programs/names"
import { notRunOf, type NotRunReason } from "../programs/not-run"
import { SAMPLES_NEED } from "../programs/report"
import { THREADS, runProgram, type Demuxer } from "../programs/run"
import { messagesOf, ranOutOfTime, type TimeLimit } from "../result"
import { MAX_SOUND_SAMPLES, refuseLargeSample, refuseLongSound } from "./limits"
import { LargeSample, NoHeader, NoNumber, PastLimit, Thrown, soundSink } from "./sink"
import type { Geometry, StartSamples } from "./sound"

/** The stream whose samples are decoded: its place in the file, and the codec ffprobe names for it. */
export type SoundStream = { index: number; codec?: string }

/** Why the samples of a stream were not read because a program was not run, as a result lists it under `not_run`. */
export type SamplesNotRun = {
  reason: NotRunReason["reason"] | "time_limit"
  program: ProgramName
  lacks?: string[]
  detail: string
}

/** Why a decoding that was tried gave no samples: the program ended badly, or wrote what cannot be read. */
export const SAMPLE_FAILURES = ["program_failed", "unreadable_output"] as const

/** A decoding that was tried and gave no samples, as a result lists it under `failed`. */
export type SamplesFailed = { reason: (typeof SAMPLE_FAILURES)[number]; program: ProgramName; detail: string }

/** What came of decoding a stream: what ffmpeg said it wrote and how many frames were handed over, or why there are none, and what ffmpeg said of the file. */
export type SamplesRead = {
  geometry?: Geometry
  frames?: number
  reported: string[]
  failed?: SamplesFailed
  notRun?: SamplesNotRun
}

/** How a stream is decoded: by which programs, and within which time. */
export type SamplesHow = { programs: Programs; time: TimeLimit }

/** The program that decodes. */
const PROGRAM = "ffmpeg" satisfies ProgramName

/** What a decoding says of a program that did not start its output with that header. */
const NO_HEADER = "ffmpeg wrote no header of the 64-bit floats it was asked for."

/** A decoding the call's time ran out on: before ffmpeg was started on the file, or while it decoded. */
function outOfTime(time: TimeLimit, started: boolean): SamplesNotRun {
  const passed = `The call's time of ${time.seconds} seconds passed before ffmpeg`
  const detail = started ? `${passed} had decoded the sound to its end.` : `${passed} was started.`
  return { reason: "time_limit", program: PROGRAM, detail }
}

/**
 * Decodes one sound stream of a file through ffmpeg, told the demuxer the package chose from the file's bytes, at
 * the stream's own rate and with its own channels. ffmpeg says both before the samples; `start` is called with them
 * and gives the taker the samples are handed to as they arrive. A program that is missing, whose build lacks what
 * the run needs or that had no time left is `notRun`; one that ran and did not give the samples to the end is
 * `failed`, though the taker may have had some of them. A sound past a limit of a read is refused, what `start` or
 * the taker throws is thrown as it is, and a call that was cancelled throws its cancellation.
 */
export async function decodeSamples(
  file: JudgedFile,
  demuxer: Demuxer,
  stream: SoundStream,
  how: SamplesHow,
  start: StartSamples,
): Promise<SamplesRead> {
  const { programs, time } = how
  const notRun = (why: SamplesNotRun): SamplesRead => ({ reported: [], notRun: why })
  const failed = (reason: SamplesFailed["reason"], detail: string, reported: string[] = []): SamplesRead => ({
    reported,
    failed: { reason, program: PROGRAM, detail },
  })
  time.live()
  if (time.passed()) return notRun(outOfTime(time, false))
  if (stream.codec === undefined) {
    return notRun({
      reason: "build_lacks",
      program: PROGRAM,
      detail: "ffprobe names no codec for the stream, so there is no decoder this build could be asked for.",
    })
  }

  const sound = soundSink(start)
  let starting = false
  let ran: Awaited<ReturnType<typeof runProgram>>
  try {
    ran = await runProgram(programs, {
      need: { ...SAMPLES_NEED, decodedCodecs: [stream.codec] },
      inputs: [{ file, demuxer }],
      rest: [
        "-map",
        `0:${stream.index}`,
        "-map_metadata",
        "-1",
        "-threads",
        String(THREADS),
        "-c:a",
        "pcm_f64be",
        "-f",
        "au",
        "-",
      ],
      bytes: sound.sink,
      timeoutMs: Math.max(1, time.left()),
      starting: () => void (starting = true),
    })
  } catch (error) {
    // A call that was cancelled ends as one, whatever else failed with it.
    time.live()
    if (error instanceof Thrown) throw error.error
    if (ranOutOfTime(error, time)) return notRun(outOfTime(time, starting))
    // The sink stopped at the first sample past the limit, so the refusal is that of the fewest samples past it.
    if (error instanceof PastLimit) refuseLongSound(MAX_SOUND_SAMPLES + 1)
    if (error instanceof LargeSample) refuseLargeSample(error.frame, error.channel)
    if (error instanceof NoHeader) return failed("unreadable_output", NO_HEADER)
    if (error instanceof NoNumber) {
      return failed("unreadable_output", "ffmpeg gave a sample that is infinite or no number.")
    }
    if (isToolError(error) && RUN_FAILURES.includes(error.code)) return failed("program_failed", error.message)
    throw error
  }
  time.live()
  if (!ran.ran) return notRun(notRunOf(ran.why))
  const { code, signal, stderr } = ran.result
  const reported = messagesOf(stderr)
  if (signal !== undefined) return failed("program_failed", `ffmpeg was stopped by ${signal}.`, reported)
  if (code !== 0) return failed("program_failed", `ffmpeg ended with exit ${code}.`, reported)
  const geometry = sound.geometry()
  if (geometry === undefined) return failed("unreadable_output", NO_HEADER, reported)
  if (!sound.whole()) return failed("unreadable_output", "ffmpeg ended well in the middle of a frame.", reported)
  return { geometry, frames: sound.frames(), reported }
}
