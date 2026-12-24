import { ToolError } from "../errors"
import type { Stream } from "../file/container/header"
import type { SampleStore } from "../samples/sound"
import { MAX_WHOLE_BITS } from "./measured"

/** The codecs that keep every sample as a whole number. */
const WHOLE_CODECS: ReadonlySet<string> = new Set([
  "pcm_u8",
  "pcm_s8",
  "pcm_s16le",
  "pcm_s16be",
  "pcm_s24le",
  "pcm_s24be",
  "pcm_s32le",
  "pcm_s32be",
  "flac",
  "alac",
])

/** The codecs that keep every sample as floating point. */
const FLOATING_CODECS: ReadonlySet<string> = new Set(["pcm_f32le", "pcm_f32be", "pcm_f64le", "pcm_f64be"])

/**
 * The codecs the package knows to lose information, whatever they are set to: what one decodes to is a decoder's
 * reading of the file. A codec that is in none of the three lists is one the package knows neither of: it may
 * keep every sample (TrueHD), or do so only as it was set (WavPack, DTS).
 */
const LOSSY_CODECS: ReadonlySet<string> = new Set([
  "mp2",
  "mp3",
  "aac",
  "vorbis",
  "opus",
  "ac3",
  "eac3",
  "pcm_alaw",
  "pcm_mulaw",
  "adpcm_ms",
  "adpcm_ima_wav",
])

/**
 * How a stream's codec keeps its samples, as far as the package knows it: whole numbers of so many bits, floating
 * point, or nothing known; and whether the codec loses information, where the package knows that of it.
 */
export function storeOf(codec: string | undefined, bits: number | undefined): { store?: SampleStore; lossy?: boolean } {
  if (codec === undefined) return {}
  if (FLOATING_CODECS.has(codec)) return { store: { numbers: "floating" }, lossy: false }
  if (LOSSY_CODECS.has(codec)) return { lossy: true }
  if (!WHOLE_CODECS.has(codec)) return {}
  const known = bits !== undefined && Number.isInteger(bits) && bits >= 1 && bits <= MAX_WHOLE_BITS
  return known ? { store: { numbers: "whole", bits }, lossy: false } : { lossy: false }
}

/** Stream places as a sentence lists them: `0`, `0 and 1`, `0, 1 and 2`. */
function list(indexes: readonly number[]): string {
  if (indexes.length < 2) return indexes.join("")
  return `${indexes.slice(0, -1).join(", ")} and ${indexes[indexes.length - 1]}`
}

/** The sound stream a call asks for, of the streams ffprobe names: the one stream of sound, or the one the call names. Refuses a file with none, a call that must name one and does not, and a call that names another kind of stream. */
export function pickStream(streams: readonly Stream[], asked: number | undefined): Stream {
  const sounds = streams.filter((stream) => stream.type === "audio")
  const [first] = sounds
  if (first === undefined) throw new ToolError("invalid_argument", "The file holds no sound stream.")
  if (asked === undefined && sounds.length === 1) return first
  const picked = sounds.find((stream) => stream.index === asked)
  if (picked !== undefined) return picked
  const indexes = sounds.map((stream) => stream.index)
  const message =
    asked === undefined
      ? `The file holds ${sounds.length} sound streams, at ${list(indexes)}, and the call names none: \`stream\` says which to measure.`
      : `Stream ${asked} of the file is no sound stream: ${sounds.length === 1 ? "its one sound stream is" : "its sound streams are"} at ${list(indexes)}.`
  throw new ToolError("invalid_argument", message, { details: { streams: indexes } })
}
