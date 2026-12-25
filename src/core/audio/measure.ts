import { ToolError } from "../errors"
import { KIND_NAMES, listKinds } from "../file/kinds"
import { sourceOf } from "../file/source"
import { readHead, tellKind } from "../file/tell"
import { openJudged } from "../judged"
import { createPrograms, type Programs } from "../programs/call"
import { CALL_TIMEOUT_MS, DEFAULT_LIMIT, REPORT_VERSION, capped, fitResult, startTimeLimit, type Cut } from "../result"
import type { ToolContext } from "../tool"
import { hearSound } from "./hear"
import { metersOf, type Metered } from "./meters"
import {
  AUDIO_KINDS,
  DECODER_NOTE,
  NO_SAMPLES_NOTE,
  PACKAGE_NOTE,
  isSound,
  type AudioFailed,
  type AudioNotRun,
  type AudioReadInput,
  type AudioReadOutput,
  type AudioStream,
} from "./schemas"
import { thresholdsOf } from "./thresholds"

/** What of a call shapes its result, beside what came of reading its sound. */
type Call = { args: AudioReadInput; limit: number; programs: Programs }

/** What came of reading a sound: what its samples gave, or why there are none, and what was said of the file. */
type Reading = { reported: string[] } & (
  { stream: AudioStream; metered: Metered } | { stream?: undefined; failed: AudioFailed[]; notRun: AudioNotRun[] }
)

/** What every result starts with: what the file is. */
type Start = Pick<AudioReadOutput, "report_version" | "method" | "path" | "kind" | "size_bytes">

/** Refuses the arguments that no file could make true, before anything is opened. */
function refuseArguments({ target_loudness, loudness_tolerance, start, end }: AudioReadInput): void {
  if (loudness_tolerance !== undefined && target_loudness === undefined) {
    throw new ToolError(
      "invalid_argument",
      "loudness_tolerance is the tolerance of target_loudness, and the call gives no target_loudness.",
    )
  }
  if (start !== undefined && end !== undefined && end <= start) {
    throw new ToolError(
      "invalid_argument",
      `The window's \`end\`, ${end}, is not after its \`start\`, ${start}: each is in seconds from the first sample.`,
    )
  }
}

/** What a result says its numbers are: of the samples the package read, of those ffmpeg decoded, or of none. */
function noteOf(stream: AudioStream | undefined): string {
  if (stream === undefined) return NO_SAMPLES_NOTE
  return stream.decoded_by === "package" ? PACKAGE_NOTE : DECODER_NOTE
}

/** The result of a call, with its lists cut to `limit` and to the bytes of a result. */
function resultOf(start: Start, reading: Reading, { args, limit, programs }: Call): AudioReadOutput {
  const counts: Cut = {}
  const reported = capped(reading.reported, limit, "reported", counts)
  const measured = reading.stream === undefined ? undefined : reading.metered.parts
  if (reading.stream !== undefined) Object.assign(counts, reading.metered.left)
  const thresholds = thresholdsOf(args, measured ?? {})
  const result: AudioReadOutput = {
    ...start,
    ...(reading.stream === undefined ? {} : { stream: reading.stream, ...reading.metered.parts }),
    ...(thresholds === undefined ? {} : { thresholds }),
    reported,
    programs: programs.used(),
    failed: reading.stream === undefined ? reading.failed : [],
    not_run: reading.stream === undefined ? reading.notRun : reading.metered.notRun,
    cut: counts,
    note: noteOf(reading.stream),
  }
  fitResult(
    result,
    [
      { name: "reported", entries: reported, excerpts: true },
      { name: "full_scale.list", entries: measured?.full_scale.list ?? [] },
      { name: "silence.inside.list", entries: measured?.silence.inside?.list ?? [] },
    ],
    counts,
  )
  if (Object.keys(counts).length === 0) delete result.cut
  return result
}

/**
 * `measure`: the samples of one sound stream of a file, measured. The file is opened once, as a call may read it,
 * and its kind told from its bytes. A PCM WAV is read by the package; every other sound is decoded by ffmpeg,
 * the stream picked from what ffprobe names. The call's time runs from before the file is opened.
 */
export async function measureAudio(
  args: AudioReadInput,
  ctx: ToolContext,
  timeoutMs = CALL_TIMEOUT_MS,
): Promise<AudioReadOutput> {
  refuseArguments(args)
  const time = startTimeLimit(timeoutMs, ctx.signal)
  try {
    const file = await openJudged(args.path, ctx)
    try {
      const source = sourceOf(file)
      const kind = await tellKind(source, await readHead(source))
      if (!isSound(kind)) {
        throw new ToolError(
          "invalid_argument",
          `The file is ${KIND_NAMES[kind]}, and the read measures ${listKinds(AUDIO_KINDS, "or")} alone.`,
          { details: { kind } },
        )
      }
      const programs = createPrograms({ ...ctx, signal: time.signal })
      const limit = args.limit ?? DEFAULT_LIMIT
      const heard = await hearSound({ file, source, kind }, { stream: args.stream, time, programs }, (told) =>
        metersOf(told, { args, limit, store: told.store, weights: told.weights }),
      )
      const reading: Reading =
        heard.stream === undefined
          ? heard
          : { stream: heard.stream, metered: heard.taker.done(), reported: heard.reported }
      const start: Start = {
        report_version: REPORT_VERSION,
        method: args.method,
        path: file.path,
        kind,
        size_bytes: file.size,
      }
      return resultOf(start, reading, { args, limit, programs })
    } finally {
      await file.close()
    }
  } finally {
    time.end()
  }
}
