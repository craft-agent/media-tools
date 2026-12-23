import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { be, bytesOf, le } from "../file/file.testing"
import { FLOAT_BYTES, type Geometry, type TakeSamples } from "./sound"

/** The bytes of a fixture: a WAV of `fixtures/`, which the README there describes. */
export function wavFixture(name: string): Uint8Array {
  return new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)))
}

/** A chunk: its name, its length, its bytes, and the byte of padding an odd length is followed by. */
export function chunk(name: string, content: ArrayLike<number>, length = content.length): Uint8Array {
  return bytesOf(name, le(length, 4), content, content.length % 2 ? [0] : [])
}

/** The `fmt ` chunk of whole numbers in the plain form. */
export function format(channels = 1, rate = 8000, bits = 16): Uint8Array {
  const align = (channels * bits) / 8
  return chunk("fmt ", bytesOf(le(1, 2), le(channels, 2), le(rate, 4), le(rate * align, 4), le(align, 2), le(bits, 2)))
}

/** A RIFF file of these chunks. */
export function wav(...chunks: Uint8Array[]): Uint8Array {
  const length = chunks.reduce((sum, each) => sum + each.length, 4)
  return bytesOf("RIFF", le(length, 4), "WAVE", ...chunks)
}

/** Where the samples a reader must give of a fixture are kept. */
export function keptPath(name: string): string {
  return fileURLToPath(new URL(`./fixtures/expected/${name}.f64`, import.meta.url))
}

/** The samples a reader must give of a fixture, as they are kept: 64-bit floats with the smallest byte first. */
export function keptSamples(name: string): Uint8Array {
  return new Uint8Array(readFileSync(keptPath(name)))
}

/** Samples as the fixtures keep them. */
export function floatBytes(samples: readonly number[]): Uint8Array {
  const bytes = new Uint8Array(samples.length * FLOAT_BYTES)
  const view = new DataView(bytes.buffer)
  samples.forEach((sample, index) => view.setFloat64(index * FLOAT_BYTES, sample, true))
  return bytes
}

/**
 * The bytes ffmpeg writes of samples kept as the fixtures keep them: an AU header of 32 bytes that says their rate
 * and their channels, then each sample with its largest byte first.
 */
export function auOf({ rate, channels }: Geometry, kept: Uint8Array): Uint8Array {
  const header = bytesOf(".snd", be(32, 4), be(0xffff_ffff, 4), be(7, 4), be(rate, 4), be(channels, 4), be(0, 8))
  const samples = kept.slice()
  for (let at = 0; at + FLOAT_BYTES <= samples.length; at += FLOAT_BYTES) {
    samples.subarray(at, at + FLOAT_BYTES).reverse()
  }
  return bytesOf(header, samples)
}

/** A taker that copies what it is handed: the samples of each piece, and all of them one after another. */
export function collector(): { take: TakeSamples; pieces: number[][]; samples(): number[] } {
  const pieces: number[][] = []
  return { take: (piece) => void pieces.push([...piece]), pieces, samples: () => pieces.flat() }
}
