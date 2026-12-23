import { describe, expect, test } from "bun:test"
import { isAbortError } from "../errors"
import { le } from "../file/file.testing"
import { MAX_READ_BYTES, sourceOfBytes, type ByteSource } from "../file/source"
import { MAX_SAMPLE_MAGNITUDE } from "./limits"
import { chunk, collector, floatBytes, format, keptSamples, wav, wavFixture } from "./samples.testing"
import { readWavHeader, readWavSamples, type WavHeader } from "./wav"

/** Every fixture with kept samples. */
const FILES = [
  "u8.wav",
  "s16.wav",
  "s24.wav",
  "s32.wav",
  "s24-named.wav",
  "s20-in-24.wav",
  "f32.wav",
  "f64.wav",
  "f32-named.wav",
  "six.wav",
  "eight.wav",
  "rf64.wav",
  "no-length.wav",
  "zero-length.wav",
  "chunks.wav",
]

/** The header of a WAV in memory that the package reads, and the pieces its samples are handed over in. */
async function readWav(bytes: Uint8Array): Promise<{ header: WavHeader; pieces: number[][] }> {
  const source = sourceOfBytes(bytes)
  const header = (await readWavHeader(source)) as WavHeader
  const taken = collector()
  await readWavSamples(source, header, taken.take)
  return { header, pieces: taken.pieces }
}

/** A WAV of whole numbers of 16 bits in the plain form: these samples, the channels of a frame one after another. */
function pcmWav(channels: number, samples: readonly number[]): Uint8Array {
  const data = samples.flatMap((sample) => le(sample & 0xffff, 2))
  return wav(format(channels), chunk("data", data))
}

/** As many samples of 16 bits as asked for, no two neighbours alike. */
function patternOf(count: number): number[] {
  return Array.from({ length: count }, (_, index) => ((index * 31) % 65_536) - 32_768)
}

/** A fixture of floating point with the sample of channel 1 at frame 3 replaced by these bytes. */
async function withSample(name: string, value: ArrayLike<number>): Promise<Uint8Array> {
  const bytes = wavFixture(name)
  const header = (await readWavHeader(sourceOfBytes(bytes))) as WavHeader
  bytes.set(value, header.dataStart + ((3 * header.channels + 1) * header.containerBits) / 8)
  return bytes
}

describe("the samples of a PCM WAV read by the package itself", () => {
  test.each(FILES)("are the kept ones: %s", async (name) => {
    const { pieces } = await readWav(wavFixture(name))
    expect(floatBytes(pieces.flat())).toEqual(keptSamples(name))
  })

  test.each([1, 3])("are handed over, where longer than one read, in pieces of whole frames: %i", async (channels) => {
    const perPiece = Math.floor(MAX_READ_BYTES / (2 * channels))
    const samples = patternOf((perPiece + 1000) * channels)
    const { pieces } = await readWav(pcmWav(channels, samples))
    expect(pieces.map((piece) => piece.length)).toEqual([perPiece * channels, 1000 * channels])
    expect(floatBytes(pieces.flat())).toEqual(floatBytes(samples.map((sample) => sample / 32_768)))
  })

  test("are none for a sound of no frames, and nothing is called", async () => {
    const { header, pieces } = await readWav(pcmWav(1, []))
    expect([header.frames, pieces]).toEqual([0, []])
  })

  test.each([
    ["a sound", wavFixture("s16.wav")],
    ["a sound of no frames", pcmWav(1, [])],
  ])("are not read for a call that was stopped: %s", async (_, bytes) => {
    const source = sourceOfBytes(bytes)
    const header = (await readWavHeader(source)) as WavHeader
    const taken = collector()
    const read = await readWavSamples(source, header, taken.take, AbortSignal.abort()).catch((error: unknown) => error)
    expect([isAbortError(read), taken.pieces]).toEqual([true, []])
  })

  test("are not taken from a read during which the call was stopped", async () => {
    const source = sourceOfBytes(wavFixture("s16.wav"))
    const header = (await readWavHeader(source)) as WavHeader
    const call = new AbortController()
    const stopping: ByteSource = {
      size: source.size,
      async read(position, length) {
        call.abort()
        return source.read(position, length)
      },
    }
    const taken = collector()
    const read = await readWavSamples(stopping, header, taken.take, call.signal).catch((error: unknown) => error)
    expect([isAbortError(read), taken.pieces]).toEqual([true, []])
  })
})

describe("a WAV whose samples are not read to the end", () => {
  /** What the samples are refused with, by a header read from the same bytes unless one is given. */
  async function refusal(source: ByteSource, header?: WavHeader): Promise<unknown> {
    const read = header ?? ((await readWavHeader(source)) as WavHeader)
    return readWavSamples(source, read, collector().take).catch((error: unknown) => error)
  }

  test.each([
    ["f32.wav", [0, 0, 0xc0, 0x7f]],
    ["f64.wav", [0, 0, 0, 0, 0, 0, 0xf0, 0x7f]],
  ])("holds a number that is none, or is infinite: %s", async (name, value) => {
    expect(await refusal(sourceOfBytes(await withSample(name, value)))).toMatchObject({
      code: "invalid_argument",
      message:
        "The file holds a sample that is infinite or no number, at frame 3 of channel 1, so its samples are not read.",
    })
  })

  test.each([1e39, -1e39])("holds a sample of %p, past the magnitude a read holds", async (value) => {
    expect(await refusal(sourceOfBytes(await withSample("f64.wav", floatBytes([value]))))).toMatchObject({
      code: "invalid_argument",
      message:
        "The sound has a sample of more than 3.4e38 times full scale, the most a read holds, at frame 3 of channel 1.",
      details: { limit_magnitude: MAX_SAMPLE_MAGNITUDE },
    })
  })

  test.each([3.4028234663852886e38, -3.4028234663852886e38])("but takes one of %p as it is", async (value) => {
    const { pieces } = await readWav(await withSample("f64.wav", floatBytes([value])))
    expect(pieces.flat()[7]).toBe(value)
  })

  test("became shorter while its samples were read", async () => {
    const whole = wavFixture("s16.wav")
    const header = (await readWavHeader(sourceOfBytes(whole))) as WavHeader
    const cut = { size: whole.length, read: sourceOfBytes(whole.subarray(0, whole.length - 1)).read }
    expect(await refusal(cut, header)).toMatchObject({
      code: "invalid_argument",
      message: expect.stringContaining("The file became shorter while it was read."),
    })
  })
})
