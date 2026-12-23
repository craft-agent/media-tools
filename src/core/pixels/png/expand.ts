import { unfit } from "../../file/picture/error"
import { MARK_SAMPLE_BYTES, PALETTE_COLOR_BYTES, PNG_SAMPLES, type PngColor } from "../../file/picture/png"
import { RGBA_BYTES, type Rgba } from "../rgba"
import { BITS_PER_BYTE, BYTE_MASK, FILTER_BYTES, rowBytes, type Pass } from "./passes"

/** How a PNG stores a pixel, with its palette and its transparent color where it has them. */
export type PngStore = {
  bits: number
  color: PngColor
  /** The data of the palette chunk: three bytes a color. */
  palette?: Uint8Array
  /** The data of the transparency chunk that marks transparency in a picture of this color. */
  transparency?: Uint8Array
}

/** Where each channel after the first stands among the channels of a pixel. */
const GREEN = 1
const BLUE = 2
const ALPHA = 3

/** The alpha of a pixel that hides what lies under it, and of one that hides nothing. */
const OPAQUE = 255
const TRANSPARENT = 0

/** What a sample of fewer than 8 bits is multiplied by, so that its largest value is 255. */
const SPREAD: Readonly<Record<number, number>> = { 1: 255, 2: 85, 4: 17 }

/** The shift that turns a count of bits into a count of whole bytes. */
const BYTE_SHIFT = 3

/** The bytes a sample takes in a row once it is taken apart: one, and two for a sample of 16 bits. */
const sampleBytesOf = (bits: number) => Math.max(1, bits >> BYTE_SHIFT)

/** Where one row of a pass lands: the byte of its first pixel, the bytes from a pixel to the next, and its pixels. */
type Line = { data: Uint8Array; to: number; step: number; width: number }

/** Takes the samples of fewer than 8 bits of a row apart, one a byte, from the highest bits of each byte on. */
function unpack(rows: Uint8Array, from: number, bits: number, samples: Uint8Array): void {
  const mask = (1 << bits) - 1
  for (let index = 0; index < samples.length; index++) {
    const bit = index * bits
    const shift = BITS_PER_BYTE - bits - (bit & (BITS_PER_BYTE - 1))
    samples[index] = (rows[from + (bit >> BYTE_SHIFT)] >> shift) & mask
  }
}

/**
 * The bytes a pixel of the transparent color holds in a row of one sample a byte or two: of each number of the
 * chunk, the bits a sample has.
 */
function namedBytes(transparency: Uint8Array, channels: number, bits: number): Uint8Array {
  const sampleBytes = sampleBytesOf(bits)
  const mask = bits < BITS_PER_BYTE ? (1 << bits) - 1 : BYTE_MASK
  const named = new Uint8Array(channels * sampleBytes)
  for (let index = 0; index < named.length; index++) {
    const channel = Math.floor(index / sampleBytes)
    const low = (channel + 1) * MARK_SAMPLE_BYTES - sampleBytes
    named[index] = transparency[low + (index % sampleBytes)] & mask
  }
  return named
}

/** Writes a row of gray samples, each the red, the green and the blue of an opaque pixel. */
function grayRow(samples: Uint8Array, from: number, sampleBytes: number, scale: number, line: Line): void {
  const { data, step, width } = line
  for (let index = 0, at = from, to = line.to; index < width; index++, at += sampleBytes, to += step) {
    const gray = samples[at] * scale
    data[to] = gray
    data[to + GREEN] = gray
    data[to + BLUE] = gray
    data[to + ALPHA] = OPAQUE
  }
}

/** Writes a row of pixels stored as a gray and an alpha. */
function grayAlphaRow(samples: Uint8Array, from: number, sampleBytes: number, line: Line): void {
  const { data, step, width } = line
  const pixelBytes = PNG_SAMPLES.gray_alpha * sampleBytes
  for (let index = 0, at = from, to = line.to; index < width; index++, at += pixelBytes, to += step) {
    const gray = samples[at]
    data[to] = gray
    data[to + GREEN] = gray
    data[to + BLUE] = gray
    data[to + ALPHA] = samples[at + sampleBytes]
  }
}

/** Writes a row of pixels stored as red, green and blue, each opaque. */
function rgbRow(samples: Uint8Array, from: number, sampleBytes: number, line: Line): void {
  const { data, step, width } = line
  const pixelBytes = PNG_SAMPLES.rgb * sampleBytes
  for (let index = 0, at = from, to = line.to; index < width; index++, at += pixelBytes, to += step) {
    data[to] = samples[at]
    data[to + GREEN] = samples[at + GREEN * sampleBytes]
    data[to + BLUE] = samples[at + BLUE * sampleBytes]
    data[to + ALPHA] = OPAQUE
  }
}

/** Writes a row of pixels stored as red, green, blue and alpha. */
function rgbaRow(samples: Uint8Array, from: number, sampleBytes: number, line: Line): void {
  const { data, step, width } = line
  const pixelBytes = PNG_SAMPLES.rgba * sampleBytes
  for (let index = 0, at = from, to = line.to; index < width; index++, at += pixelBytes, to += step) {
    data[to] = samples[at]
    data[to + GREEN] = samples[at + GREEN * sampleBytes]
    data[to + BLUE] = samples[at + BLUE * sampleBytes]
    data[to + ALPHA] = samples[at + ALPHA * sampleBytes]
  }
}

/**
 * Writes a row of indexes as the colors of the palette, each with its alpha, and opaque where `alphas` ends
 * before it.
 */
function paletteRow(samples: Uint8Array, from: number, palette: Uint8Array, alphas: Uint8Array, line: Line): void {
  const { data, step, width } = line
  const colors = palette.length / PALETTE_COLOR_BYTES
  for (let index = 0, to = line.to; index < width; index++, to += step) {
    const color = samples[from + index]
    if (color >= colors) throw unfit("A pixel names a color past the end of its palette.")
    const at = color * PALETTE_COLOR_BYTES
    data[to] = palette[at]
    data[to + GREEN] = palette[at + GREEN]
    data[to + BLUE] = palette[at + BLUE]
    data[to + ALPHA] = color < alphas.length ? alphas[color] : OPAQUE
  }
}

/** Makes each pixel of a row transparent whose stored bytes are all those of the transparent color. */
function clearNamed(samples: Uint8Array, from: number, named: Uint8Array, line: Line): void {
  const { data, step, width } = line
  for (let index = 0, at = from, to = line.to; index < width; index++, at += named.length, to += step) {
    let same = 0
    while (same < named.length && samples[at + same] === named[same]) same++
    if (same === named.length) data[to + ALPHA] = TRANSPARENT
  }
}

/**
 * Writes the pixels of one pass into a picture. `rows` holds the pass's unfiltered rows from `offset` on, each
 * behind the byte where its filter stood.
 */
export function expand(rows: Uint8Array, offset: number, pass: Pass, store: PngStore, picture: Rgba): void {
  const { bits, color, palette = new Uint8Array(0), transparency } = store
  const channels = PNG_SAMPLES[color]
  const stride = FILTER_BYTES + rowBytes(pass.width, channels, bits)
  const sampleBytes = sampleBytesOf(bits)
  const scale = SPREAD[bits] ?? 1
  const unpacked = bits < BITS_PER_BYTE ? new Uint8Array(pass.width) : undefined
  const named =
    transparency !== undefined && (color === "gray" || color === "rgb")
      ? namedBytes(transparency, channels, bits)
      : undefined
  const alphas = transparency ?? new Uint8Array(0)
  const step = pass.dx * RGBA_BYTES
  for (let row = 0; row < pass.height; row++) {
    const start = offset + row * stride + FILTER_BYTES
    const to = ((pass.y0 + row * pass.dy) * picture.width + pass.x0) * RGBA_BYTES
    const line = { data: picture.data, to, step, width: pass.width }
    if (unpacked !== undefined) unpack(rows, start, bits, unpacked)
    const samples = unpacked ?? rows
    const from = unpacked === undefined ? start : 0
    // A sample of two bytes is read by its first, the upper one.
    switch (color) {
      case "gray":
        grayRow(samples, from, sampleBytes, scale, line)
        break
      case "gray_alpha":
        grayAlphaRow(samples, from, sampleBytes, line)
        break
      case "rgb":
        rgbRow(samples, from, sampleBytes, line)
        break
      case "rgba":
        rgbaRow(samples, from, sampleBytes, line)
        break
      case "palette":
        paletteRow(samples, from, palette, alphas, line)
        break
    }
    if (named !== undefined) clearNamed(samples, from, named, line)
  }
}
