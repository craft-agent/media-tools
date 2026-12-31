import { setImmediate } from "node:timers/promises"
import { ToolError, isAbortError } from "../../errors"
import { ascii, holds, viewOf } from "../../file/bytes"
import { MAX_READ_BYTES, span, type ByteSource } from "../../file/source"
import { MAX_SAMPLE_MAGNITUDE, MAX_SAMPLE_RATE, MAX_SOUND_CHANNELS, refuseLongWritten } from "../limits"
import type { TakeSamples } from "../sound"
import { FULL_SCALE_16, FULL_SCALE_24, readWavHeader, readWavSamples, type WavHeader } from "../wav"
import {
  CODING_IDENTIFIER,
  EXTENSION_START_BYTES,
  FLOATING,
  FORMAT_BYTES,
  MIN_EXTENSION_BYTES,
  NAMED_FORM,
  NAMED_FORMAT_BYTES,
  WHOLE,
} from "./format"
import { throwIfStopped } from "./read"

/** The bits of a whole number a WAV the package writes holds a sample in. */
export const WRITTEN_BITS = [16, 24] as const

/** How a WAV the package writes stores a sample: as a whole number of 16 or of 24 bits, or as 32-bit floating point. */
export type WrittenStore = { numbers: "whole"; bits: (typeof WRITTEN_BITS)[number] } | { numbers: "floating" }

/** A sound as a WAV is written of it. */
export type WavSound = {
  /** Samples a second. */
  rate: number
  channels: number
  /** The mask of the channels the sound names, as a WAV's header gives it; 0 where a mask says nothing of them. */
  mask: number
  /** Every sample, the channels of a frame one after another, as numbers where full scale is 1. */
  samples: Float64Array
}

/** A WAV that was read back: its length, and its bytes for the writing of a file. */
export type WrittenWav = {
  /** The bytes of the file. */
  size: number
  /** The frames it holds. */
  frames: number
  /**
   * The file's bytes as they come, in pieces of at most one read: what stands before the samples, then the samples
   * in whole frames. It can be gone through more than once.
   */
  content: AsyncIterable<Uint8Array>
}

/** The bits of a sample of floating point as a WAV is written of it. */
const FLOATING_BITS = 32

/** The mask a file in the plain form is taken to have, by its channels: the centre for one, left and right for two. */
const PLAIN_MASKS: Readonly<Partial<Record<number, number>>> = { 1: 0x4, 2: 0x3 }

/** The first number past every mask of the 18 channels a mask can name. */
const MASK_END = 1 << 18

/** The bytes of what a `fact` chunk holds, and of each length a header gives. */
const LENGTH_BYTES = 4

/** Where a WAV gives the length of what follows that length, and where its `fmt ` chunk gives the bytes a second. */
const FILE_LENGTH_AT = 4
const BYTE_RATE_AT = 28

/** The bytes of a whole `fact` chunk, and of the name and length the `data` chunk starts with. */
const FACT_CHUNK_BYTES = 12
const DATA_START_BYTES = 8

/** A sample a store does not hold, which a read-back passes on as it is. */
class UnheldSample extends ToolError {
  constructor(message: string) {
    super("internal_error", message)
  }
}

/**
 * Gives what takes the samples of a WAV as they are read back, once, from the header the package's reader read of
 * the bytes: what a tool measures of a file it wrote, it measures from what is read of it.
 */
export type HeardBack = (header: WavHeader) => TakeSamples

/** What a taker of the samples read back threw, carried through the reading to be thrown as it is. */
class TakerThrew extends Error {
  constructor(readonly thrown: unknown) {
    super("A taker of the samples read back threw.")
  }
}

/** A call into a taker, whose failure is the taker's own and none of the reading back. */
function taking<Given>(call: () => Given): Given {
  try {
    return call()
  } catch (error) {
    throw new TakerThrew(error)
  }
}

/**
 * The whole number that stands for a sample where full scale is `scale`: the nearest one, a half going away from
 * zero, and the largest one for what comes to one more than it.
 */
function wholeOf(sample: number, scale: number): number {
  // What is no number fails the comparison. A sample the smallest step past full scale would round to it.
  if (!(Math.abs(sample) <= 1)) {
    throw new UnheldSample(
      "A sound with a sample past full scale, or one that is no number, is given to no file of whole numbers: a tool refuses it first.",
    )
  }
  // Exact, the scale being a power of two.
  const scaled = sample * scale
  const magnitude = Math.abs(scaled)
  const down = Math.floor(magnitude)
  const whole = magnitude - down >= 0.5 ? down + 1 : down
  // A file holds one zero, and a reader gives the positive one of it.
  if (whole === 0) return 0
  if (scaled < 0) return -whole
  return whole === scale ? scale - 1 : whole
}

/** A sample as it is, where floating point of a WAV the package writes takes it. */
function floatingOf(sample: number): number {
  if (!(Math.abs(sample) <= MAX_SAMPLE_MAGNITUDE)) {
    throw new UnheldSample(
      "A sound with a sample of a larger magnitude than a read holds, or one that is no number, is given to no file of floating point: a tool refuses it first.",
    )
  }
  return sample
}

/** What the largest whole number of a store stands under: full scale. */
function scaleOf(bits: (typeof WRITTEN_BITS)[number]): number {
  return bits === 16 ? FULL_SCALE_16 : FULL_SCALE_24
}

/** What a store holds of a sample, as the number a reader gives of it. */
export function storedOf(sample: number, store: WrittenStore): number {
  if (store.numbers === "floating") return Math.fround(floatingOf(sample))
  const scale = scaleOf(store.bits)
  return wholeOf(sample, scale) / scale
}

/** The bits a sample takes in a file of this store. */
function bitsOf(store: WrittenStore): number {
  return store.numbers === "floating" ? FLOATING_BITS : store.bits
}

/** Fills `into` with the samples from `first` on, as a file of this store holds them: as many as it has room for. */
function putSamples(into: Uint8Array, samples: Float64Array, first: number, store: WrittenStore): void {
  const view = viewOf(into)
  const count = (into.length * 8) / bitsOf(store)
  if (store.numbers === "floating") {
    for (let index = 0; index < count; index++) {
      view.setFloat32(index * 4, floatingOf(samples[first + index]!), true)
    }
    return
  }
  const scale = scaleOf(store.bits)
  if (store.bits === 16) {
    for (let index = 0; index < count; index++) view.setInt16(index * 2, wholeOf(samples[first + index]!, scale), true)
    return
  }
  for (let index = 0, at = 0; index < count; index++, at += 3) {
    // A byte takes the lowest eight bits of what it is given, so these are the three bytes in two's complement.
    const whole = wholeOf(samples[first + index]!, scale)
    into[at] = whole
    into[at + 1] = whole >> 8
    into[at + 2] = whole >> 16
  }
}

/** Bytes one after another. */
function joined(parts: readonly Uint8Array[]): Uint8Array {
  const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) {
    bytes.set(part, at)
    at += part.length
  }
  return bytes
}

/** The four bytes of a length, the smallest first. */
function lengthBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(LENGTH_BYTES)
  viewOf(bytes).setUint32(0, length, true)
  return bytes
}

/** What a chunk starts with: its name, then the length of what it holds. */
function chunkStart(name: string, length: number): Uint8Array {
  return joined([ascii(name), lengthBytes(length)])
}

/** Whether the WAV of a sound takes the form that names its channels. */
function isNamed({ channels, mask }: WavSound, store: WrittenStore): boolean {
  const wide = store.numbers === "whole" && store.bits === 24
  return wide || channels > 2 || (mask !== 0 && mask !== PLAIN_MASKS[channels])
}

/** The bytes a frame of a sound takes in a file of this store. */
function frameBytesOf({ channels }: WavSound, store: WrittenStore): number {
  return (channels * bitsOf(store)) / 8
}

/** What the `fmt ` chunk of the WAV of a sound holds. */
function formatContent(sound: WavSound, store: WrittenStore): Uint8Array {
  const { rate, channels, mask } = sound
  const named = isNamed(sound, store)
  const coding = store.numbers === "floating" ? FLOATING : WHOLE
  const bits = bitsOf(store)
  const frameBytes = frameBytesOf(sound, store)
  // The plain form of floating point ends with a length of 0, of what would follow.
  const plainBytes = store.numbers === "floating" ? EXTENSION_START_BYTES : FORMAT_BYTES
  const content = new Uint8Array(named ? NAMED_FORMAT_BYTES : plainBytes)
  const view = viewOf(content)
  view.setUint16(0, named ? NAMED_FORM : coding, true)
  view.setUint16(2, channels, true)
  view.setUint32(4, rate, true)
  view.setUint32(8, rate * frameBytes, true)
  view.setUint16(12, frameBytes, true)
  view.setUint16(14, bits, true)
  if (named) {
    view.setUint16(16, MIN_EXTENSION_BYTES, true)
    view.setUint16(18, bits, true)
    view.setUint32(20, mask, true)
    view.setUint16(24, coding, true)
    content.set(CODING_IDENTIFIER, 26)
  }
  return content
}

/** The bytes the samples of a sound take in a file of this store, without the byte that pads an odd length. */
function dataBytesOf({ samples }: WavSound, store: WrittenStore): number {
  return (samples.length * bitsOf(store)) / 8
}

/** The bytes of the WAV of a sound up to its samples: where they end is where the samples start. */
function headerOfSound(sound: WavSound, store: WrittenStore): Uint8Array {
  const format = formatContent(sound, store)
  const dataBytes = dataBytesOf(sound, store)
  const frames = sound.samples.length / sound.channels
  const fact = store.numbers === "floating" ? [chunkStart("fact", LENGTH_BYTES), lengthBytes(frames)] : []
  const rest = joined([
    ascii("WAVE"),
    chunkStart("fmt ", format.length),
    format,
    ...fact,
    chunkStart("data", dataBytes),
  ])
  // The length of the file counts the byte that pads an odd length of the samples.
  return joined([chunkStart("RIFF", rest.length + dataBytes + (dataBytes % 2)), rest])
}

/** The bytes of the WAV of a sound by position, those of its samples made as they are asked for. */
function sourceOfSound(sound: WavSound, store: WrittenStore): ByteSource {
  const header = headerOfSound(sound, store)
  const dataBytes = dataBytesOf(sound, store)
  const dataStart = header.length
  const dataEnd = dataStart + dataBytes
  const size = dataEnd + (dataBytes % 2)
  return {
    size,
    async read(position, length) {
      const bytes = new Uint8Array(span(position, length, size))
      const end = position + bytes.length
      if (position < dataStart) bytes.set(header.subarray(position, end))
      const from = Math.max(position, dataStart)
      const to = Math.min(end, dataEnd)
      if (from < to) {
        const width = bitsOf(store) / 8
        if ((from - dataStart) % width !== 0 || (to - dataStart) % width !== 0) {
          throw new ToolError("internal_error", "The bytes of a sound's samples are read in whole samples.")
        }
        // The bytes are made with no reading of a file between them, so nothing else lets a stop or a time limit
        // arrive between two pieces.
        await setImmediate()
        putSamples(bytes.subarray(from - position, to - position), sound.samples, (from - dataStart) / width, store)
      }
      // The byte of padding is the 0 the array started with.
      return bytes
    },
  }
}

/** The mistake of a tool that asks for a WAV of what none is written of. */
function unwritable(message: string): ToolError {
  return new ToolError("internal_error", message)
}

/** Whether a number is a whole one from 1 to `most`. */
function isCount(value: number, most: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= most
}

/** Whether a mask has no bit, or one for each of so many channels, among those that name a channel. */
function isMask(mask: number, channels: number): boolean {
  if (!(Number.isInteger(mask) && mask >= 0 && mask < MASK_END)) return false
  let named = 0
  for (let left = mask; left > 0; left >>>= 1) named += left & 1
  return named === 0 || named === channels
}

/** Refuses a sound or a store no WAV is written of. All but a sound that is too long are a tool's mistakes. */
function refuseUnwritable({ rate, channels, mask, samples }: WavSound, store: WrittenStore): void {
  if (!isCount(rate, MAX_SAMPLE_RATE)) {
    throw unwritable(
      `A sound a WAV is written of has a whole number of samples a second, from 1 to ${MAX_SAMPLE_RATE.toLocaleString("en-US")}.`,
    )
  }
  if (!isCount(channels, MAX_SOUND_CHANNELS)) {
    throw unwritable(`A sound a WAV is written of has a whole number of channels, from 1 to ${MAX_SOUND_CHANNELS}.`)
  }
  if (!(samples.length >= channels && samples.length % channels === 0)) {
    throw unwritable("A sound a WAV is written of has at least one frame, and in each a sample of every channel.")
  }
  if (!isMask(mask, channels)) {
    throw unwritable(
      "A sound a WAV is written of has a mask of no bit, or of one bit for each of its channels among the first 18.",
    )
  }
  const bits: unknown = store.numbers === "whole" ? store.bits : undefined
  if (!(store.numbers === "floating" || bits === 16 || bits === 24)) {
    throw unwritable(
      "A sound a WAV is written of has its samples stored as whole numbers of 16 or of 24 bits, or as floating point.",
    )
  }
  refuseLongWritten(samples.length)
}

/** What differs in the first of these facts that reads as another than was written; undefined where none does. */
function firstDifference(facts: readonly (readonly [string, unknown, unknown])[]): string | undefined {
  for (const [what, read, written] of facts) {
    if (read !== written) return `${what} reads as ${read} and not as ${written}`
  }
  return undefined
}

/**
 * What differs in the bytes of a WAV that the package's reader holds against nothing: the length of the file and the
 * one it gives of itself, the bytes a second, the `fact` chunk and the byte of padding.
 */
async function unheldDifference(
  source: ByteSource,
  sound: WavSound,
  store: WrittenStore,
  dataStart: number,
): Promise<string | undefined> {
  const dataBytes = dataBytesOf(sound, store)
  const size = dataStart + dataBytes + (dataBytes % 2)
  if (source.size !== size) return `the length of the file reads as ${source.size} and not as ${size}`
  const start = await source.read(0, dataStart)
  if (start.length < dataStart) {
    return `what stands before the samples reads as ${start.length} bytes and not as ${dataStart}`
  }
  const view = viewOf(start)
  const facts: [string, number, number][] = [
    ["the length the file gives of itself", view.getUint32(FILE_LENGTH_AT, true), size - FILE_LENGTH_AT - LENGTH_BYTES],
    ["the number of bytes a second", view.getUint32(BYTE_RATE_AT, true), sound.rate * frameBytesOf(sound, store)],
  ]
  if (store.numbers === "floating") {
    const at = dataStart - DATA_START_BYTES - FACT_CHUNK_BYTES
    if (!holds(start, ascii("fact"), at)) return "the chunk before the data chunk is not the fact chunk"
    const frames = sound.samples.length / sound.channels
    facts.push(
      ["the length of its fact chunk", view.getUint32(at + 4, true), LENGTH_BYTES],
      ["the number of frames of its fact chunk", view.getUint32(at + 8, true), frames],
    )
  }
  const differs = firstDifference(facts)
  if (differs !== undefined) return differs
  if (dataBytes % 2 !== 0 && (await source.read(size - 1, 1))[0] !== 0) return "the byte of padding is not 0"
  return undefined
}

/**
 * What some bytes give that is not the sound and the store they were written of. Each piece of samples is handed to
 * the taker `heard` gives once it was held to the sound, and none after a sample that is another.
 */
async function differenceFrom(
  source: ByteSource,
  sound: WavSound,
  store: WrittenStore,
  signal?: AbortSignal,
  heard?: HeardBack,
): Promise<string | undefined> {
  const header = await readWavHeader(source, signal)
  if ("coding" in header) return `the coding of its samples, ${header.coding}, is one the package does not read`
  const { channels, samples } = sound
  const differs = firstDifference([
    ["the rate", header.rate, sound.rate],
    ["the number of channels", header.channels, channels],
    ["the number of frames", header.frames, samples.length / channels],
    ["the start of the samples, which tells the form,", header.dataStart, headerOfSound(sound, store).length],
    ["the number of bits a sample takes", header.containerBits, bitsOf(store)],
    ["the kind of number a sample is", header.store.numbers, store.numbers],
    [
      "the number of valid bits of a sample",
      header.store.numbers === "whole" ? header.store.bits : FLOATING_BITS,
      bitsOf(store),
    ],
    ["the mask of the channels", header.mask ?? 0, isNamed(sound, store) ? sound.mask : 0],
  ])
  if (differs !== undefined) return differs
  const unheld = await unheldDifference(source, sound, store, header.dataStart)
  if (unheld !== undefined) return unheld
  const take = heard === undefined ? undefined : taking(() => heard(header))
  let at = 0
  let wrong: number | undefined
  await readWavSamples(
    source,
    header,
    (piece) => {
      for (let index = 0; index < piece.length && wrong === undefined; index++) {
        if (!Object.is(piece[index], storedOf(samples[at + index]!, store))) wrong = at + index
      }
      at += piece.length
      if (take !== undefined && wrong === undefined) taking(() => take(piece))
    },
    signal,
  )
  if (wrong !== undefined) {
    return `the sample at frame ${Math.floor(wrong / channels)} of channel ${wrong % channels} is another`
  }
  if (at !== samples.length) return `it gives ${at} samples and not ${samples.length}`
  return undefined
}

/**
 * Holds the bytes of a WAV to the sound it was written of, as the package's reader reads them: the form, the
 * rate, the channels, their mask, the frames and every sample as the store holds it; and beyond what that reader
 * looks at, the lengths the file gives and its byte of padding. Bytes that read as anything else are the
 * package's mistake, and so are bytes the reader refuses. A call that was stopped, and a sample of the
 * sound that the store does not hold, are thrown as they are. With `heard`, each piece of samples the reader gives
 * is handed on once it was held; what `heard` or its taker throws is thrown as it is, and is no failure of the
 * reading back.
 */
export async function heldToSound(
  source: ByteSource,
  sound: WavSound,
  store: WrittenStore,
  signal?: AbortSignal,
  heard?: HeardBack,
): Promise<void> {
  let differs: string | undefined
  let refused: { cause: unknown } | undefined
  try {
    differs = await differenceFrom(source, sound, store, signal, heard)
  } catch (error) {
    if (error instanceof TakerThrew) throw error.thrown
    if (isAbortError(error) || error instanceof UnheldSample) throw error
    differs = "the package's reader does not read it"
    refused = { cause: error }
  }
  if (differs === undefined) return
  throw new ToolError(
    "internal_error",
    `A WAV the package wrote does not read back as the sound that went in: ${differs}.`,
    refused,
  )
}

/**
 * The bytes of a WAV, each time they are gone through: what stands before the samples, then the samples in pieces of
 * whole frames, as many as one read holds.
 */
function contentOf(
  source: ByteSource,
  dataStart: number,
  frameBytes: number,
  signal?: AbortSignal,
): AsyncIterable<Uint8Array> {
  const pieceBytes = Math.max(1, Math.floor(MAX_READ_BYTES / frameBytes)) * frameBytes
  return {
    async *[Symbol.asyncIterator]() {
      throwIfStopped(signal)
      yield await source.read(0, dataStart)
      for (let at = dataStart; at < source.size; at += pieceBytes) {
        throwIfStopped(signal)
        yield await source.read(at, Math.min(pieceBytes, source.size - at))
      }
    },
  }
}

/**
 * The WAV of a sound: its length, its frames and its bytes, which are read back and held to the sound before any
 * of them is given. The bytes are made from the samples as they are asked for, so the samples must stay as they
 * are until the file is written: they are made a second time for the file, sample by sample by the same code and in
 * whole samples, as they were read back. A sound with a sample the store does not hold is a tool's mistake here: a
 * tool refuses it first. With `heard`, the samples read back are handed on as {@link heldToSound} hands them, so
 * that a tool measures the file from what is read of it, in the one reading.
 */
export async function writtenWav(
  sound: WavSound,
  store: WrittenStore,
  signal?: AbortSignal,
  heard?: HeardBack,
): Promise<WrittenWav> {
  throwIfStopped(signal)
  refuseUnwritable(sound, store)
  const source = sourceOfSound(sound, store)
  await heldToSound(source, sound, store, signal, heard)
  const content = contentOf(source, headerOfSound(sound, store).length, frameBytesOf(sound, store), signal)
  return { size: source.size, frames: sound.samples.length / sound.channels, content }
}
