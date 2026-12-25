import { askHeader } from "../file/container/read"
import { headerOf, type Stream } from "../file/container/header"
import { DEMUXER_OF } from "../file/kinds"
import type { ByteSource } from "../file/source"
import type { JudgedFile } from "../judged"
import type { Programs } from "../programs/call"
import { ranOutOfTime, type TimeLimit } from "../result"
import { decodeSamples } from "../samples/decode"
import type { Geometry, SampleStore, TakeSamples } from "../samples/sound"
import { readWavHeader, readWavSamples, type WavHeader } from "../samples/wav"
import { channelsOfLayout, channelsOfMask, layoutOfChannels, weightsOf, type ChannelName } from "./layouts"
import type { AudioFailed, AudioKind, AudioNotRun, AudioStream } from "./schemas"
import { pickStream, storeOf } from "./stream"

/** The most channels of a sound that names no layout which are still weighed, each by 1. */
const MAX_UNNAMED_CHANNELS = 2

/** What a result says of streams ffprobe did not number as it lists them. */
const NO_NUMBERS = "ffprobe numbered the streams of the file in no order that names one."

/**
 * What is told of a sound before its first sample is handed on: its geometry, and what its file says of the
 * samples.
 */
export type Told = Geometry & {
  /** How the stream stores a sample, where the package knows. */
  store?: SampleStore
  /** The channels the stream names, in the order of a frame, where it names channels the package knows. */
  names?: readonly ChannelName[]
  /** The weight of each channel for the loudness; none where the channels are not told apart. */
  weights?: readonly number[]
  /** The frames the samples come to, where a header says so before they are read. */
  frames?: number
}

/** What takes the samples of a sound as they are read. */
export type Taker = { take: TakeSamples }

/** How a sound is read: which stream of its file, by which programs, and within which time. */
export type HearHow = { stream?: number; time: TimeLimit; programs: Programs }

/** A file that is open and told to hold a sound. */
export type OpenedSound = {
  file: JudgedFile
  source: ByteSource
  kind: AudioKind
}

/**
 * What came of reading a sound: its stream and the taker that was handed its samples, or why there are none, and
 * what was said of the file.
 */
export type Heard<Taking extends Taker> = { reported: string[] } & (
  { stream: AudioStream; taker: Taking } | { stream?: undefined; failed: AudioFailed[]; notRun: AudioNotRun[] }
)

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
function unread(
  reported: string[],
  failed?: Omit<AudioFailed, "what">,
  notRun?: Omit<AudioNotRun, "what">,
): Heard<never> {
  return {
    reported,
    failed: failed === undefined ? [] : [{ ...failed, what: "samples" }],
    notRun: notRun === undefined ? [] : [{ ...notRun, what: "samples" }],
  }
}

/** What a WAV's header, as the package reads it, tells of the sound, and what a result says of its stream. */
export function toldOfWav(header: WavHeader): { told: Told; stream: AudioStream } {
  const { rate, channels, store, mask, frames } = header
  const names: readonly ChannelName[] | undefined = mask === undefined ? undefined : channelsOfMask(mask, channels)
  const weights = names === undefined ? unnamedWeights(channels) : weightsOf(names)
  const layout = names === undefined ? undefined : layoutOfChannels(names)
  const told: Told = {
    rate,
    channels,
    store,
    ...(names === undefined ? {} : { names }),
    ...(weights === undefined ? {} : { weights }),
    frames,
  }
  const stream: AudioStream = {
    index: 0,
    sample_rate: rate,
    channels,
    ...(layout === undefined ? {} : { channel_layout: layout }),
    decoded_by: "package",
    ...storedOf(store),
  }
  return { told, stream }
}

/**
 * Reads a WAV the package reads itself; undefined for one of a coding it does not read. A read the call's time stops
 * gives no sound, and one of a call that was cancelled throws.
 */
async function hearWav<Taking extends Taker>(
  source: ByteSource,
  { stream: asked, time }: HearHow,
  start: (told: Told) => Taking,
): Promise<Heard<Taking> | undefined> {
  try {
    const header = await readWavHeader(source, time.signal)
    if ("coding" in header) return undefined
    pickStream([{ index: 0, type: "audio" }], asked)
    const { told, stream } = toldOfWav(header)
    const taker = start(told)
    await readWavSamples(source, header, taker.take, time.signal)
    time.live()
    return { stream, taker, reported: [] }
  } catch (error) {
    // A call that was cancelled ends as one, whatever else failed with it.
    time.live()
    if (!ranOutOfTime(error, time)) throw error
    const detail = `The call's time of ${time.seconds} seconds passed before the samples were read to their end.`
    return unread([], undefined, { reason: "time_limit", detail })
  }
}

/**
 * The layout a result names a decoded stream by, its channels and their weights: by the word ffprobe gives, where
 * the package knows it and it has the channels that decoded. A word the package does not know may name a channel
 * that is weighed otherwise, so nothing is weighed. A word of other channels than decoded names none of those
 * that did, which are then weighed as those of a stream that names no layout.
 */
function decodedChannels(
  picked: Stream,
  { channels }: Geometry,
): Pick<Told, "names" | "weights"> & { layout?: string } {
  const word = picked.channel_layout
  if (word === undefined) return { weights: unnamedWeights(channels) }
  const names = channelsOfLayout(word)
  if (names === undefined) return {}
  if (names.length !== channels) return { weights: unnamedWeights(channels) }
  return { layout: word, names, weights: weightsOf(names) }
}

/** What ffprobe read of the rate and the channels where it is not what decoded. */
function otherThanDecoded(picked: Stream, { rate, channels }: Geometry): Pick<AudioStream, "header"> {
  const header = {
    ...(picked.sample_rate === undefined || picked.sample_rate === rate ? {} : { sample_rate: picked.sample_rate }),
    ...(picked.channels === undefined || picked.channels === channels ? {} : { channels: picked.channels }),
  }
  return Object.keys(header).length === 0 ? {} : { header }
}

/** Reads a sound that ffprobe reads the streams of and ffmpeg decodes. */
async function hearDecoded<Taking extends Taker>(
  { file, kind }: OpenedSound,
  { stream: asked, time, programs }: HearHow,
  start: (told: Told) => Taking,
): Promise<Heard<Taking>> {
  const demuxer = DEMUXER_OF[kind]
  const read = await askHeader(file, demuxer, { programs, time })
  if (read.said === undefined) return unread(read.reported, read.failed, read.notRun)
  const header = headerOf(read.said, file.size, Number.MAX_SAFE_INTEGER)
  if (header === undefined) {
    return unread(read.reported, { reason: "unreadable_output", program: "ffprobe", detail: NO_NUMBERS })
  }
  const picked = pickStream(header.streams, asked)
  const { store, lossy } = storeOf(picked.codec, picked.bits_per_sample)

  let sound: { stream: AudioStream; taker: Taking } | undefined
  const decoded = await decodeSamples(
    file,
    demuxer,
    { index: picked.index, codec: picked.codec },
    { programs, time },
    (geometry) => {
      const { layout, names, weights } = decodedChannels(picked, geometry)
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
      const told: Told = {
        ...geometry,
        ...(store === undefined ? {} : { store }),
        ...(names === undefined ? {} : { names }),
        ...(weights === undefined ? {} : { weights }),
      }
      sound = { stream, taker: start(told) }
      return sound.taker.take
    },
  )
  const reported = [...read.reported, ...decoded.reported]
  if (decoded.failed !== undefined || decoded.notRun !== undefined) {
    return unread(reported, decoded.failed, decoded.notRun)
  }
  // A decoding that neither failed nor was left out said its geometry, on which the taker was made.
  const { stream, taker } = sound!
  return { stream, taker, reported }
}

/**
 * Reads one sound stream of a file and hands its samples to the taker `start` makes, once, when the sound's geometry
 * is known. A PCM WAV is read by the package; every other sound is decoded by ffmpeg, the stream picked from what
 * ffprobe names. A sound that could not be read gives why and no taker, though a decoding that failed may have
 * handed one some of the samples. A call that was cancelled throws, and what `start` throws is thrown as it is.
 */
export async function hearSound<Taking extends Taker>(
  opened: OpenedSound,
  how: HearHow,
  start: (told: Told) => Taking,
): Promise<Heard<Taking>> {
  const own = opened.kind === "wav" ? await hearWav(opened.source, how, start) : undefined
  return own ?? (await hearDecoded(opened, how, start))
}
