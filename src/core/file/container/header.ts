import { seconds } from "../time"
import { isNone, microseconds, oneOf, whole, word, type Said, type Section } from "./said"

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
const NO_DURATION = "ffprobe gives no duration to divide the file's size by."
const NO_RATE = "The file's size over its duration is no whole number of bits a second that a result can give."

/** What a stream holds, as ffprobe names it. */
export const STREAM_TYPES = ["video", "audio", "subtitle", "data", "attachment"] as const

export type StreamType = (typeof STREAM_TYPES)[number]

/** What the header says of one stream. */
export type Stream = {
  /** The stream's place in the file, from 0. */
  index: number
  type?: StreamType
  codec?: string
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
  }
}

/** What the header says of the stream at `index`: its type and its codec. */
function streamOf(section: Section, index: number): Stream {
  const { take, absent } = takerOf(section)
  const type = take("type", "codec_type", oneOf(STREAM_TYPES))
  const codec = take("codec", "codec_name", word)
  return given({ index, type, codec, absent })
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
