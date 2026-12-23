import { ToolError } from "../errors"
import { askHeader } from "../file/container/read"
import { headerOf, type Stream } from "../file/container/header"
import { DEMUXER_OF, KIND_NAMES, listKinds, type Kind } from "../file/kinds"
import { sourceOf, type ByteSource } from "../file/source"
import { readHead, tellKind } from "../file/tell"
import { openJudged, type JudgedFile } from "../judged"
import { createPrograms, type Programs } from "../programs/call"
import {
  CALL_TIMEOUT_MS,
  DEFAULT_LIMIT,
  REPORT_VERSION,
  capped,
  fitResult,
  ranOutOfTime,
  startTimeLimit,
  type Cut,
  type TimeLimit,
} from "../result"
import { decodeSamples } from "../samples/decode"
import type { Geometry, SampleStore } from "../samples/sound"
import { readWavHeader, readWavSamples } from "../samples/wav"
import type { ToolContext } from "../tool"
import { channelsOfLayout, channelsOfMask, layoutOfChannels, weightsOf, type ChannelName } from "./layouts"
import { metersOf, type Metered } from "./meters"
import {
  AUDIO_KINDS,
  DECODER_NOTE,
  NO_SAMPLES_NOTE,
  PACKAGE_NOTE,
  type AudioFailed,
  type AudioKind,
  type AudioNotRun,
  type AudioReadInput,
  type AudioReadOutput,
  type AudioStream,
} from "./schemas"
import { pickStream, storeOf } from "./stream"
import { thresholdsOf } from "./thresholds"

/** The most channels of a sound that names no layout which are still weighed, each by 1. */
const MAX_UNNAMED_CHANNELS = 2

/** What a result says of streams ffprobe did not number as it lists them. */
const NO_NUMBERS = "ffprobe numbered the streams of the file in no order that names one."

/** What a call reads its sound with. */
type Call = { args: AudioReadInput; limit: number; time: TimeLimit; programs: Programs }

/** What came of reading a sound: what its samples gave, or why there are none, and what was said of the file. */
type Heard = { reported: string[] } & (
  | { stream: AudioStream; metered: Metered; note: string }
  | { stream?: undefined; failed: AudioFailed[]; notRun: AudioNotRun[] }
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

/** Whether a kind of file holds a sound the read measures. */
function isSound(kind: Kind): kind is AudioKind {
  return (AUDIO_KINDS as readonly Kind[]).includes(kind)
}

/** The weights of a sound whose layout nothing names: 1 for each of one or two channels, and none for more. */
function unnamedWeights(channels: number): number[] | undefined {
  return channels <= MAX_UNNAMED_CHANNELS ? new Array<number>(channels).fill(1) : undefined
}

/** What a result says of how a stream stores a sample, where the package knows. */
function storedOf(store: SampleStore | undefined): Pick<AudioStream, "stored" | "bits"> {
  if (store === undefined) return {}
  return store.numbers === "whole" ? { stored: "whole", bits: store.bits } : { stored: "floating" }
}

/** A sound whose samples were not read: why, and what was said of the file. */
function unread(reported: string[], failed?: Omit<AudioFailed, "what">, notRun?: Omit<AudioNotRun, "what">): Heard {
  return {
    reported,
    failed: failed === undefined ? [] : [{ ...failed, what: "samples" }],
    notRun: notRun === undefined ? [] : [{ ...notRun, what: "samples" }],
  }
}

/**
 * Measures a WAV the package reads itself; undefined for one of a coding it does not read. A read the call's time
 * stops gives no measure, and one of a call that was cancelled throws.
 */
async function hearWav(source: ByteSource, { args, limit, time }: Call): Promise<Heard | undefined> {
  try {
    const header = await readWavHeader(source, time.signal)
    if ("coding" in header) return undefined
    pickStream([{ index: 0, type: "audio" }], args.stream)
    const { rate, channels, store, mask } = header
    const names: readonly ChannelName[] | undefined = mask === undefined ? undefined : channelsOfMask(mask, channels)
    const weights = names === undefined ? unnamedWeights(channels) : weightsOf(names)
    const meters = metersOf(header, { args, limit, store, weights })
    await readWavSamples(source, header, meters.take, time.signal)
    time.live()
    const layout = names === undefined ? undefined : layoutOfChannels(names)
    const stream: AudioStream = {
      index: 0,
      sample_rate: rate,
      channels,
      ...(layout === undefined ? {} : { channel_layout: layout }),
      decoded_by: "package",
      ...storedOf(store),
    }
    return { stream, metered: meters.done(), note: PACKAGE_NOTE, reported: [] }
  } catch (error) {
    // A call that was cancelled ends as one, whatever else failed with it.
    time.live()
    if (!ranOutOfTime(error, time)) throw error
    const detail = `The call's time of ${time.seconds} seconds passed before the samples were read to their end.`
    return unread([], undefined, { reason: "time_limit", detail })
  }
}

/**
 * The layout a result names a decoded stream by, and the weights of its channels: by the word ffprobe gives, where
 * the package knows it and it has the channels that decoded. A word the package does not know may name a channel
 * that is weighed otherwise, so nothing is weighed. A word of other channels than decoded names none of those
 * that did, which are then weighed as those of a stream that names no layout.
 */
function decodedChannels(picked: Stream, { channels }: Geometry): { layout?: string; weights?: number[] } {
  const word = picked.channel_layout
  if (word === undefined) return { weights: unnamedWeights(channels) }
  const names = channelsOfLayout(word)
  if (names === undefined) return {}
  if (names.length !== channels) return { weights: unnamedWeights(channels) }
  return { layout: word, weights: weightsOf(names) }
}

/** What ffprobe read of the rate and the channels where it is not what decoded. */
function otherThanDecoded(picked: Stream, { rate, channels }: Geometry): Pick<AudioStream, "header"> {
  const header = {
    ...(picked.sample_rate === undefined || picked.sample_rate === rate ? {} : { sample_rate: picked.sample_rate }),
    ...(picked.channels === undefined || picked.channels === channels ? {} : { channels: picked.channels }),
  }
  return Object.keys(header).length === 0 ? {} : { header }
}

/** Measures a sound that ffprobe reads the streams of and ffmpeg decodes. */
async function hearDecoded(file: JudgedFile, kind: AudioKind, call: Call): Promise<Heard> {
  const { args, limit, time, programs } = call
  const demuxer = DEMUXER_OF[kind]
  const read = await askHeader(file, demuxer, { programs, time })
  if (read.said === undefined) return unread(read.reported, read.failed, read.notRun)
  const header = headerOf(read.said, file.size, Number.MAX_SAFE_INTEGER)
  if (header === undefined) {
    return unread(read.reported, { reason: "unreadable_output", program: "ffprobe", detail: NO_NUMBERS })
  }
  const picked = pickStream(header.streams, args.stream)
  const { store, lossy } = storeOf(picked.codec, picked.bits_per_sample)

  let sound: { stream: AudioStream; meters: ReturnType<typeof metersOf> } | undefined
  const decoded = await decodeSamples(
    file,
    demuxer,
    { index: picked.index, codec: picked.codec },
    { programs, time },
    (geometry) => {
      const { layout, weights } = decodedChannels(picked, geometry)
      const stream: AudioStream = {
        index: picked.index,
        ...(picked.codec === undefined ? {} : { codec: picked.codec }),
        sample_rate: geometry.rate,
        channels: geometry.channels,
        ...(layout === undefined ? {} : { channel_layout: layout }),
        decoded_by: "ffmpeg",
        ...storedOf(store),
        ...(lossy === undefined ? {} : { lossy }),
        ...otherThanDecoded(picked, geometry),
      }
      sound = { stream, meters: metersOf(geometry, { args, limit, store, weights }) }
      return sound.meters.take
    },
  )
  const reported = [...read.reported, ...decoded.reported]
  if (decoded.failed !== undefined || decoded.notRun !== undefined) {
    return unread(reported, decoded.failed, decoded.notRun)
  }
  // A decoding that neither failed nor was left out said its geometry, on which the meters were made.
  const { stream, meters } = sound!
  return { stream, metered: meters.done(), note: DECODER_NOTE, reported }
}

/** The result of a call, with its lists cut to `limit` and to the bytes of a result. */
function resultOf(start: Start, heard: Heard, { args, limit, programs }: Call): AudioReadOutput {
  const counts: Cut = {}
  const reported = capped(heard.reported, limit, "reported", counts)
  const measured = heard.stream === undefined ? undefined : heard.metered.parts
  if (heard.stream !== undefined) Object.assign(counts, heard.metered.left)
  const thresholds = thresholdsOf(args, measured ?? {})
  const result: AudioReadOutput = {
    ...start,
    ...(heard.stream === undefined ? {} : { stream: heard.stream, ...heard.metered.parts }),
    ...(thresholds === undefined ? {} : { thresholds }),
    reported,
    programs: programs.used(),
    failed: heard.stream === undefined ? heard.failed : [],
    not_run: heard.stream === undefined ? heard.notRun : heard.metered.notRun,
    cut: counts,
    note: heard.stream === undefined ? NO_SAMPLES_NOTE : heard.note,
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
      const call: Call = { args, limit: args.limit ?? DEFAULT_LIMIT, time, programs }
      const own = kind === "wav" ? await hearWav(source, call) : undefined
      const heard = own ?? (await hearDecoded(file, kind, call))
      const start: Start = {
        report_version: REPORT_VERSION,
        method: args.method,
        path: file.path,
        kind,
        size_bytes: file.size,
      }
      return resultOf(start, heard, call)
    } finally {
      await file.close()
    }
  } finally {
    time.end()
  }
}
