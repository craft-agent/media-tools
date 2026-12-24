import type { ByteSink } from "../exec"
import { ascii, holds, viewOf } from "../file/bytes"
import { MAX_SAMPLE_MAGNITUDE, MAX_SOUND_SAMPLES, refuseLargeStream } from "./limits"
import { FLOAT_BYTES, type Geometry, type StartSamples, type TakeSamples } from "./sound"

/**
 * The header of the AU stream ffmpeg writes: the name it starts with, the bytes of it that are read, the most bytes
 * it may say it takes, and the number it gives 64-bit floating point. Its numbers have their largest byte first.
 */
const AU_NAME = ascii(".snd")
const AU_HEADER_BYTES = 24
const MAX_AU_HEADER_BYTES = 4096
const AU_FLOAT_64 = 7

/** The frames of one piece a sink hands on. */
const PIECE_FRAMES = 8192

/** What a sink throws on output that does not start with the header it was asked for. */
export class NoHeader extends Error {}

/** What a sink throws where the samples would pass the most a read holds. */
export class PastLimit extends Error {}

/** What a sink throws on a sample that is no number, or is infinite. */
export class NoNumber extends Error {}

/** What a sink throws on a number of a magnitude past the most a read holds, with where it stands. */
export class LargeSample extends Error {
  /** The frame the sample stands at, counted from the first. */
  readonly frame: number
  /** The channel the sample is of, counted from the first. */
  readonly channel: number

  /** A sample past the magnitude, at `frame` of `channel`. */
  constructor(frame: number, channel: number) {
    super()
    this.frame = frame
    this.channel = channel
  }
}

/**
 * Carries what the start or the taker of the samples threw out of a run, so that none of it is read as a failure of
 * the program or as the call's time.
 */
export class Thrown extends Error {
  /** What was thrown. */
  readonly error: unknown

  /** Carries `error`. */
  constructor(error: unknown) {
    super()
    this.error = error
  }
}

/** Calls what is the taker's own, and carries what it throws. */
function calling<Given>(call: () => Given): Given {
  try {
    return call()
  } catch (error) {
    throw new Thrown(error)
  }
}

/** What an AU header says: the bytes it takes, and what follows it. A header of anything else is refused. */
function auHeaderOf(header: Uint8Array): { length: number; geometry: Geometry } {
  const view = viewOf(header)
  const length = view.getUint32(4)
  const encoding = view.getUint32(12)
  const rate = view.getUint32(16)
  const channels = view.getUint32(20)
  const told = holds(header, AU_NAME) && length >= AU_HEADER_BYTES && length <= MAX_AU_HEADER_BYTES
  if (!told || encoding !== AU_FLOAT_64 || rate === 0 || channels === 0) throw new NoHeader()
  return { length, geometry: { rate, channels } }
}

/**
 * Cuts 64-bit floats with their largest byte first, in chunks that end anywhere, into whole frames of `channels` and
 * hands them on in an array of its own. It throws where the samples handed on would pass `maxSamples`, and on a
 * sample that is no number or is past the magnitude a read holds.
 */
function frameCutter(channels: number, take: TakeSamples, maxSamples: number) {
  const frameBytes = channels * FLOAT_BYTES
  const staged = new Uint8Array(PIECE_FRAMES * frameBytes)
  const view = new DataView(staged.buffer)
  const piece = new Float64Array(PIECE_FRAMES * channels)
  let filled = 0
  let samples = 0

  const handOn = (count: number) => {
    if (samples + count > maxSamples) throw new PastLimit()
    for (let index = 0; index < count; index++) {
      const value = view.getFloat64(index * FLOAT_BYTES, false)
      // What is no number fails both comparisons.
      if (!(value <= MAX_SAMPLE_MAGNITUDE && value >= -MAX_SAMPLE_MAGNITUDE)) {
        if (!Number.isFinite(value)) throw new NoNumber()
        const at = samples + index
        throw new LargeSample(Math.floor(at / channels), at % channels)
      }
      piece[index] = value
    }
    samples += count
    take(count === piece.length ? piece : piece.subarray(0, count))
  }

  return {
    cut(chunk: Uint8Array) {
      for (let from = 0; from < chunk.length;) {
        const part = chunk.subarray(from, from + staged.length - filled)
        staged.set(part, filled)
        filled += part.length
        from += part.length
        const frames = Math.floor(filled / frameBytes)
        if (frames === 0) continue
        handOn(frames * channels)
        staged.copyWithin(0, frames * frameBytes, filled)
        filled -= frames * frameBytes
      }
    },
    frames: () => samples / channels,
    whole: () => filled === 0,
  }
}

/**
 * Takes the AU stream ffmpeg writes, in chunks that end anywhere. Once its header says the rate and the channels,
 * they are held to the limits of a read, `start` gives the taker for them, and whole frames are handed to it. `sink`
 * is what a run writes into, `geometry()` what the header said, once it is whole, `frames()` the frames that were
 * handed on, and `whole()` whether a whole header came and what followed it ends with a frame. The sink throws on a
 * header of anything else, where the samples handed on would pass `maxSamples`, on a sample that is no number or is
 * past the magnitude a read holds, and what `start` or the taker threw, carried.
 */
export function soundSink(
  start: StartSamples,
  maxSamples = MAX_SOUND_SAMPLES,
): { sink: ByteSink; geometry(): Geometry | undefined; frames(): number; whole(): boolean } {
  const header = new Uint8Array(AU_HEADER_BYTES)
  let headed = 0
  /** The bytes of the header that are still to be passed over. */
  let skipped = 0
  let said: Geometry | undefined
  let cutter: ReturnType<typeof frameCutter> | undefined

  return {
    sink: {
      // The bound is this sink's own: the runner's would read as a failure of the program.
      max: Number.MAX_SAFE_INTEGER,
      take(chunk) {
        let from = 0
        if (cutter === undefined) {
          from = Math.min(chunk.length, AU_HEADER_BYTES - headed)
          header.set(chunk.subarray(0, from), headed)
          headed += from
          if (headed < AU_HEADER_BYTES) return
          const { length, geometry } = auHeaderOf(header)
          refuseLargeStream(geometry)
          const take = calling(() => start(geometry))
          said = geometry
          skipped = length - AU_HEADER_BYTES
          cutter = frameCutter(geometry.channels, (piece) => calling(() => take(piece)), maxSamples)
        }
        const passed = Math.min(skipped, chunk.length - from)
        skipped -= passed
        cutter.cut(chunk.subarray(from + passed))
      },
    },
    geometry: () => (skipped === 0 ? said : undefined),
    frames: () => cutter?.frames() ?? 0,
    whole: () => cutter !== undefined && skipped === 0 && cutter.whole(),
  }
}
