import { orientationOf, parseMatrix, shownSize } from "../orientation"
import type { Orientation, Size } from "../picture/types"
import { seconds } from "../time"
import {
  isNone,
  microseconds,
  oneOf,
  positive,
  ratio,
  sectionsOf,
  whole,
  word,
  type Ratio,
  type Said,
  type Section,
} from "./said"

/**
 * What the header of a video or of a sound file says, as ffprobe read it: the container, and each stream in the
 * file's order. Every value is the header's claim as that build reads it, and no count. A value ffprobe does not
 * give is left out, with the reason under its name in `absent`. No text a header holds is taken: a title, a
 * language and the name of an attached file are other people's words.
 */

/** Why a value is not given, by the value's name. */
export type Absent = Record<string, string>

/** Why a value is not given, each as a sentence that holds nothing of the file. */
export const GIVES_NONE = "ffprobe gives none."
export const NO_SUCH_VALUE = "ffprobe printed what is no such value."
const SQUARE_SAMPLES = "The size as shown takes the samples as square."
const NO_ORIENTATION = "The display matrix is no turn or flip that keeps a picture on its grid."
const UNREAD_ORIENTATION = "The orientation was not read, so no size as shown follows."
const NO_STORED_SIZE = "ffprobe gives no size as stored to work it out from."
const NO_WIDTH = "The sample aspect ratio leaves the picture no width a result can give."
const NO_DURATION = "ffprobe gives no duration to divide the file's size by."
const NO_RATE = "The file's size over its duration is no whole number of bits a second that a result can give."

/** What a stream holds, as ffprobe names it. */
export const STREAM_TYPES = ["video", "audio", "subtitle", "data", "attachment"] as const

export type StreamType = (typeof STREAM_TYPES)[number]

/** What the header says of one stream, and of a video how its picture is stored and shown. */
export type Stream = {
  /** The stream's place in the file, from 0. */
  index: number
  type?: StreamType
  codec?: string

  /** The size as stored. */
  width?: number
  height?: number
  sample_aspect_ratio?: Ratio
  orientation?: Orientation
  /** The nine numbers of a display matrix that is no orientation, as the container gives them. */
  display_matrix?: number[]
  shown?: Size

  absent?: Absent
}

/** What the header says of the container. */
export type Container = {
  duration?: { seconds: number }
  /** The file's size over the duration, in whole bits a second: the package's own division. */
  bit_rate?: number
  absent?: Absent
}

/** A header as ffprobe read it: the container, the first streams and how many streams there are. */
export type Header = { container: Container; streams: Stream[]; stream_count: number }

/** The microseconds of a second. */
const MICROSECONDS = 1_000_000n

/** The bits of a byte. */
const BYTE_BITS = 8n

/** How ffprobe names the side data that holds a display matrix. */
const DISPLAY_MATRIX = "Display Matrix"

/** The orientation of a picture that is shown as it is stored. */
const AS_STORED: Orientation = { mirror: false, turn: 0 }

/** The ratio of samples that are as wide as they are high. */
const SQUARE: Ratio = { num: 1, den: 1 }

/** The object without the keys that hold nothing, and without an `absent` that names no value. */
function given<Values extends { absent?: Absent }>(values: Values): Values {
  const kept = Object.entries(values).filter(([name, value]) =>
    name === "absent" ? Object.keys(value as Absent).length > 0 : value !== undefined,
  )
  return Object.fromEntries(kept) as Values
}

/** Takes values out of a section, and keeps why a value is not there. */
function takerOf(section: Section) {
  const absent: Absent = {}
  return {
    absent,
    /** The value ffprobe printed under `key`, read by `read`; where it is none, the reason is kept under `name`. */
    take<Value>(name: string, key: string, read: (value: unknown) => Value | undefined): Value | undefined {
      const value = read(section[key])
      if (value === undefined) absent[name] = isNone(section[key]) ? GIVES_NONE : NO_SUCH_VALUE
      return value
    },
    /** Keeps `reason` for the value `name`, which is then not given. */
    lack(name: string, reason: string): undefined {
      absent[name] = reason
      return undefined
    },
  }
}

type Taker = ReturnType<typeof takerOf>

/**
 * How a stored picture is brought to the way it is shown, from the display matrix the container gives: one of the
 * eight orientations, or the matrix as it is. A stream with no matrix is shown as stored.
 */
function orientationIn(section: Section, { lack }: Taker): Pick<Stream, "orientation" | "display_matrix"> {
  const data = sectionsOf(section.side_data_list).find((each) => each.side_data_type === DISPLAY_MATRIX)
  if (data === undefined) return { orientation: AS_STORED }
  const matrix = parseMatrix(data.displaymatrix)
  if (matrix === undefined) return { orientation: lack("orientation", NO_SUCH_VALUE) }
  const orientation = orientationOf(matrix)
  if (orientation !== undefined) return { orientation }
  return { orientation: lack("orientation", NO_ORIENTATION), display_matrix: matrix }
}

/**
 * The size a video stream is shown at: its stored size by its sample aspect ratio, then its orientation. Samples
 * of no known ratio are taken as square. A stream with no stored size or no orientation has none, with the reason.
 */
function shownOf(
  stored: Partial<Size>,
  samples: Ratio | undefined,
  turned: Pick<Stream, "orientation" | "display_matrix">,
  { lack }: Taker,
): Size | undefined {
  const { width, height } = stored
  if (width === undefined || height === undefined) return lack("shown", NO_STORED_SIZE)
  if (turned.orientation === undefined) {
    return lack("shown", turned.display_matrix === undefined ? UNREAD_ORIENTATION : NO_ORIENTATION)
  }
  return shownSize({ width, height }, samples ?? SQUARE, turned.orientation) ?? lack("shown", NO_WIDTH)
}

/** What the header says of the picture of a video stream. */
function videoOf(section: Section, taker: Taker): Partial<Stream> {
  const { take, absent } = taker
  const width = take("width", "width", positive)
  const height = take("height", "height", positive)
  const samples = take("sample_aspect_ratio", "sample_aspect_ratio", ratio(":"))
  if (samples === undefined) absent.sample_aspect_ratio += ` ${SQUARE_SAMPLES}`
  const turned = orientationIn(section, taker)
  return {
    width,
    height,
    sample_aspect_ratio: samples,
    ...turned,
    shown: shownOf({ width, height }, samples, turned, taker),
  }
}

/** What the header says of the stream at `index`: its type and its codec, and what a video has more. */
function streamOf(section: Section, index: number): Stream {
  const taker = takerOf(section)
  const type = taker.take("type", "codec_type", oneOf(STREAM_TYPES))
  const codec = taker.take("codec", "codec_name", word)
  const more = type === "video" ? videoOf(section, taker) : {}
  return given({ index, type, codec, ...more, absent: taker.absent })
}

/**
 * What the header says of the container: its duration, and the bit rate that follows from the duration and the
 * file's size, rounded to the nearest whole bit a second with a half away from zero.
 */
function containerOf(format: Section, sizeBytes: number): Container {
  const micros = microseconds(format.duration)
  if (micros === undefined) {
    return { absent: { duration: isNone(format.duration) ? GIVES_NONE : NO_SUCH_VALUE, bit_rate: NO_DURATION } }
  }
  const duration = { seconds: seconds({ ticks: micros, perSecond: MICROSECONDS }) }
  if (micros === 0n) return { duration, absent: { bit_rate: NO_DURATION } }
  const rate = (2n * BigInt(sizeBytes) * BYTE_BITS * MICROSECONDS + micros) / (2n * micros)
  // A rate that rounds to no bit, or to more bits than a number holds, would stand for another one.
  if (rate < 1n || rate > BigInt(Number.MAX_SAFE_INTEGER)) return { duration, absent: { bit_rate: NO_RATE } }
  return { duration, bit_rate: Number(rate) }
}

/**
 * Reads the header out of what ffprobe printed for a file of `sizeBytes`: the container, and the first `limit`
 * streams of as many as there are. Undefined where the streams are not numbered as they are listed, from 0 on,
 * which is no list ffprobe prints.
 */
export function headerOf(said: Said, sizeBytes: number, limit: number): Header | undefined {
  if (said.streams.some((section, index) => whole(section.index) !== index)) return undefined
  return {
    container: containerOf(said.format, sizeBytes),
    streams: said.streams.slice(0, limit).map(streamOf),
    stream_count: said.streams.length,
  }
}
