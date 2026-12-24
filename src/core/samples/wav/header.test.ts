import { describe, expect, test } from "bun:test"
import { isAbortError } from "../../errors"
import { bytesOf, le } from "../../file/file.testing"
import { sourceOfBytes, type ByteSource } from "../../file/source"
import { chunk, format, wav, wavFixture } from "../samples.testing"
import type { SampleStore } from "../sound"
import { readWavHeader, type WavHeader } from "./header"

/** What the README of the fixtures says of a file, beside where its samples start. */
type Told = Omit<WavHeader, "dataStart">

/** The two ways a sample is stored, and a header of two channels and 32 frames. */
const whole = (bits: number): SampleStore => ({ numbers: "whole", bits })
const floating: SampleStore = { numbers: "floating" }
const stereo = (rate: number, store: SampleStore, containerBits: number): Told => ({
  rate,
  channels: 2,
  store,
  containerBits,
  frames: 32,
})

/** The headers more than one fixture has. */
const u8: Told = { rate: 8000, channels: 1, store: whole(8), containerBits: 8, frames: 33 }
const s16 = stereo(44_100, whole(16), 16)

/** Every fixture with kept samples, and what its header says. */
const FILES: readonly (readonly [string, Told])[] = [
  ["u8.wav", u8],
  ["s16.wav", s16],
  ["s24.wav", stereo(48_000, whole(24), 24)],
  ["s32.wav", stereo(48_000, whole(32), 32)],
  ["s24-named.wav", { ...stereo(48_000, whole(24), 24), mask: 3 }],
  ["s20-in-24.wav", { ...stereo(96_000, whole(20), 24), mask: 3 }],
  ["f32.wav", stereo(48_000, floating, 32)],
  ["f64.wav", stereo(48_000, floating, 64)],
  ["f32-named.wav", { ...stereo(48_000, floating, 32), mask: 3 }],
  ["six.wav", { rate: 48_000, channels: 6, store: whole(16), containerBits: 16, mask: 0x3f, frames: 16 }],
  ["eight.wav", { rate: 192_000, channels: 8, store: whole(16), containerBits: 16, frames: 8 }],
  ["rf64.wav", s16],
  ["no-length.wav", s16],
  ["zero-length.wav", s16],
  ["chunks.wav", u8],
]

describe("the header of a PCM WAV", () => {
  test.each(FILES)("is what the README tells: %s", async (name, told) => {
    const header = (await readWavHeader(sourceOfBytes(wavFixture(name)))) as WavHeader
    const { dataStart, ...rest } = header
    expect(rest).toEqual(told)
    expect(dataStart).toBeGreaterThan(0)
  })

  test("takes the valid bits of a header that gives none for those of the container", async () => {
    const bytes = wavFixture("s20-in-24.wav")
    bytes[38] = 0
    expect(await readWavHeader(sourceOfBytes(bytes))).toMatchObject({ store: whole(24), containerBits: 24 })
  })

  test("gives no mask where the form that names its channels names none", async () => {
    const bytes = wavFixture("s24-named.wav")
    bytes[40] = 0
    expect(await readWavHeader(sourceOfBytes(bytes))).not.toHaveProperty("mask")
  })

  test.each([22, 24])("is read where the form that names its channels gives %i bytes to itself", async (extension) => {
    const content = wavFixture("s24-named.wav").slice(20, 60)
    content.set(le(extension, 2), 16)
    const further = new Uint8Array(extension - 22)
    const bytes = wav(chunk("fmt ", bytesOf(content, further)), chunk("data", new Uint8Array(6)))
    expect(await readWavHeader(sourceOfBytes(bytes))).toMatchObject({ channels: 2, containerBits: 24, frames: 1 })
  })

  test("is of no frames where its samples take no bytes and end the file", async () => {
    const bytes = wav(format(), chunk("data", []))
    expect(await readWavHeader(sourceOfBytes(bytes))).toMatchObject({ channels: 1, frames: 0 })
  })

  test("is not read for a call that was stopped, however short the file", async () => {
    for (const bytes of [wavFixture("s16.wav"), new Uint8Array(3)]) {
      const read = await readWavHeader(sourceOfBytes(bytes), AbortSignal.abort()).catch((error: unknown) => error)
      expect(isAbortError(read)).toBe(true)
    }
  })

  // The reads of `s16.wav`: the file's start, the start of `fmt `, its bytes, the start of `data`.
  test.each([2, 4])("is not given where the call was stopped during read %i", async (stopped) => {
    const source = sourceOfBytes(wavFixture("s16.wav"))
    const call = new AbortController()
    let reads = 0
    const stopping: ByteSource = {
      size: source.size,
      async read(position, length) {
        if (++reads === stopped) call.abort()
        return source.read(position, length)
      },
    }
    const read = await readWavHeader(stopping, call.signal).catch((error: unknown) => error)
    expect([isAbortError(read), reads]).toEqual([true, stopped])
  })
})

describe("a WAV of a coding the package does not read", () => {
  test("is given the number of its coding, which is no refusal", async () => {
    expect(await readWavHeader(sourceOfBytes(wavFixture("alaw.wav")))).toEqual({ coding: 6 })
  })

  test("has the number of the named form where its identifier is not a tag's", async () => {
    const bytes = wavFixture("s24-named.wav")
    bytes[59] = 0
    expect(await readWavHeader(sourceOfBytes(bytes))).toEqual({ coding: 0xfffe })
  })

  test("is one of whole numbers of 12 bits, which is not judged by the bytes of its frames", async () => {
    const bytes = wavFixture("s16.wav")
    bytes[34] = 12
    expect(await readWavHeader(sourceOfBytes(bytes))).toEqual({ coding: 1 })
  })
})
