import { ToolError } from "../errors"
import { viewOf } from "../file/bytes"
import { MAX_READ_BYTES, type ByteSource } from "../file/source"
import { MAX_SAMPLE_MAGNITUDE, refuseLargeSample } from "./limits"
import type { TakeSamples } from "./sound"
import type { WavHeader } from "./wav/header"
import { readWhole, throwIfStopped } from "./wav/read"

export { readWavHeader, type OtherCoding, type WavHeader } from "./wav/header"

/** What the largest number of each width of whole number stands under: full scale. */
const FULL_SCALE_8 = 128
export const FULL_SCALE_16 = 32_768
export const FULL_SCALE_24 = 8_388_608
const FULL_SCALE_32 = 2_147_483_648

/**
 * Writes the first `count` samples of `bytes`, as a WAV stores them, into `into` as numbers where full scale is 1,
 * and gives the place of the first that a read does not take, or -1 where it takes each: one that is no number, or
 * of a magnitude past the most a read holds. That sample is written too, and nothing after it.
 */
function convert(bytes: Uint8Array, header: WavHeader, into: Float64Array, count: number): number {
  const view = viewOf(bytes)
  if (header.store.numbers === "floating") {
    const narrow = header.containerBits === 32
    for (let index = 0; index < count; index++) {
      const value = narrow ? view.getFloat32(index * 4, true) : view.getFloat64(index * 8, true)
      into[index] = value
      // What is no number fails both comparisons.
      if (!(value <= MAX_SAMPLE_MAGNITUDE && value >= -MAX_SAMPLE_MAGNITUDE)) return index
    }
    return -1
  }
  switch (header.containerBits) {
    case 8:
      for (let index = 0; index < count; index++) into[index] = (bytes[index]! - FULL_SCALE_8) / FULL_SCALE_8
      break
    case 16:
      for (let index = 0; index < count; index++) into[index] = view.getInt16(index * 2, true) / FULL_SCALE_16
      break
    case 24:
      for (let index = 0, at = 0; index < count; index++, at += 3) {
        // The three bytes are put at the top of 32 bits and brought down again, which keeps the sign.
        const top = (bytes[at]! << 8) | (bytes[at + 1]! << 16) | (bytes[at + 2]! << 24)
        into[index] = (top >> 8) / FULL_SCALE_24
      }
      break
    case 32:
      for (let index = 0; index < count; index++) into[index] = view.getInt32(index * 4, true) / FULL_SCALE_32
      break
  }
  return -1
}

/**
 * Reads the samples a header found and hands them to `take` in pieces of whole frames, as many as one read holds. A
 * sample that is no number or is past the magnitude a read holds refuses the file, and so does a file that became
 * shorter since it was opened.
 */
export async function readWavSamples(
  source: ByteSource,
  header: WavHeader,
  take: TakeSamples,
  signal?: AbortSignal,
): Promise<void> {
  throwIfStopped(signal)
  const { channels, frames, dataStart } = header
  const frameBytes = (channels * header.containerBits) / 8
  const framesPerPiece = Math.max(1, Math.floor(MAX_READ_BYTES / frameBytes))
  const piece = new Float64Array(Math.min(framesPerPiece, frames) * channels)
  for (let frame = 0; frame < frames; frame += framesPerPiece) {
    const taken = Math.min(framesPerPiece, frames - frame)
    const bytes = await readWhole(source, dataStart + frame * frameBytes, taken * frameBytes, signal)
    const count = taken * channels
    const wrong = convert(bytes, header, piece, count)
    if (wrong >= 0) {
      const at = frame + Math.floor(wrong / channels)
      const channel = wrong % channels
      if (Number.isFinite(piece[wrong]!)) refuseLargeSample(at, channel)
      throw new ToolError(
        "invalid_argument",
        `The file holds a sample that is infinite or no number, at frame ${at} of channel ${channel}, so its samples are not read.`,
      )
    }
    take(count === piece.length ? piece : piece.subarray(0, count))
  }
}
