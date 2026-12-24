import { describe, expect, test } from "bun:test"
import { bytesOf, le, sparse } from "../../file/file.testing"
import { sourceOfBytes, type ByteSource } from "../../file/source"
import { chunk, format, wav, wavFixture } from "../samples.testing"
import { readWavHeader } from "./header"

/** What the message of a file that does not go on as a WAV does starts with. */
const DAMAGED = "The file starts as a WAV does and does not go on as one, so none of its samples are read. "

/** The length of 32 bits that stands for one that is not there. */
const NONE = 0xffff_ffff

/** A fixture with the bytes from `at` on replaced. */
function changed(name: string, at: number, bytes: ArrayLike<number> | string): Uint8Array {
  const file = wavFixture(name)
  file.set(bytesOf(bytes), at)
  return file
}

/** An RF64 file of these chunks. */
function rf64(...chunks: Uint8Array[]): Uint8Array {
  return bytesOf("RF64", le(NONE, 4), "WAVE", ...chunks)
}

/** A `ds64` chunk that gives the samples `length` bytes. */
function ds64(length: number): Uint8Array {
  return chunk("ds64", bytesOf(le(0, 8), le(length, 8), le(0, 8)))
}

/** The `fmt ` chunk of one channel of A-law, a coding the package does not read. */
const aLaw = chunk("fmt ", bytesOf(le(6, 2), le(1, 2), le(8000, 4), le(8000, 4), le(1, 2), le(8, 2)))

/** The `fmt ` chunk of `s24-named.wav`, saying it gives `extension` bytes to what follows its first 18. */
function named(extension: number): Uint8Array {
  const content = wavFixture("s24-named.wav").slice(20, 60)
  content.set(le(extension, 2), 16)
  return chunk("fmt ", content)
}

/** Two frames of one channel of 16 bits, and the header they have. */
const samples = chunk("data", [1, 0, 2, 0])
const two = { channels: 1, frames: 2 }

/** `count` chunks that hold nothing. */
const junk = (count: number) => Array.from({ length: count }, () => chunk("JUNK", []))

/** The header of a file of these bytes. */
const read = (bytes: Uint8Array) => readWavHeader(sourceOfBytes(bytes))

/** What the header of these bytes is refused with. */
function refusal(source: ByteSource | Uint8Array): Promise<unknown> {
  return readWavHeader(source instanceof Uint8Array ? sourceOfBytes(source) : source).catch((error: unknown) => error)
}

/** Expects a file to be refused as one that does not go on as a WAV does, with the sentence on what is wrong. */
async function expectDamaged(file: ByteSource | Uint8Array, wrong: string): Promise<void> {
  expect(await refusal(file)).toMatchObject({ code: "invalid_argument", message: DAMAGED + wrong })
}

/** The sentences more than one test expects. */
const PAST_END = "A chunk before the samples runs past the end of the file."
const INSIDE_START = "The file ends inside the first eight bytes of a chunk, before its samples."
const NO_DATA = "The file holds no data chunk, where its samples would stand."

describe("a file that does not go on as a WAV does", () => {
  test("is one that does not start with its names, or ends inside them", async () => {
    const message =
      "The file does not start as a WAV does, with RIFF or RF64, a length and WAVE, so none of its samples are read."
    for (const bytes of [
      changed("s16.wav", 0, "RIFX"),
      changed("s16.wav", 8, "AVI "),
      wavFixture("s16.wav").subarray(0, 11),
    ]) {
      expect(await refusal(bytes)).toMatchObject({ code: "invalid_argument", message })
    }
  })

  test("has a chunk past its end, ends inside the start of one, or has no samples", async () => {
    await expectDamaged(wav(chunk("JUNK", [0, 0], 100)), PAST_END)
    await expectDamaged(bytesOf(wav(format()), "data", [1]), INSIDE_START)
    await expectDamaged(wav(format()), NO_DATA)
    await expectDamaged(wav(chunk("JUNK", [0]).subarray(0, 9)), NO_DATA)
  })

  test("has more chunks before its samples than are walked", async () => {
    expect(await read(wav(format(), ...junk(4095), samples))).toMatchObject(two)
    const many = "More than 4,096 chunks stand before the samples."
    await expectDamaged(wav(format(), ...junk(4096), samples), many)
    // The `ds64` chunk of an RF64 file is one of them.
    expect(await read(rf64(ds64(4), format(), ...junk(4094), samples))).toMatchObject(two)
    await expectDamaged(rf64(ds64(4), format(), ...junk(4095), samples), many)
  })

  test("has no format before its samples, or two", async () => {
    const none = "No fmt chunk, which says how the samples are stored, comes before the data chunk."
    await expectDamaged(wav(samples), none)
    await expectDamaged(wav(samples, format()), none)
    await expectDamaged(
      wav(format(), format(), samples),
      "A second fmt chunk stands before the samples, and two readers would not agree on which of them counts.",
    )
  })

  test("has a format too short for what it says", async () => {
    await expectDamaged(
      wav(chunk("fmt ", new Uint8Array(14)), samples),
      "The fmt chunk has 14 bytes, fewer than the 16 it takes.",
    )
    await expectDamaged(
      changed("s16.wav", 20, le(0xfffe, 2)),
      "The fmt chunk says it names its channels and has 16 bytes, fewer than the 40 that takes.",
    )
  })

  test("gives the form that names its channels a length that is not its own", async () => {
    const data = chunk("data", new Uint8Array(6))
    for (const short of [0, 21]) {
      await expectDamaged(
        wav(named(short), data),
        `The fmt chunk says it names its channels, and gives ${short} bytes to what takes 22.`,
      )
    }
    await expectDamaged(wav(named(23), data), "The fmt chunk gives 23 bytes to what follows its first 18, and has 22.")
  })

  test("gives no channel, or no sampling rate", async () => {
    await expectDamaged(changed("s16.wav", 22, [0, 0]), "The fmt chunk gives no channel.")
    await expectDamaged(changed("s16.wav", 24, [0, 0, 0, 0]), "The fmt chunk gives no sampling rate.")
  })

  test("gives a frame other bytes than its samples take", async () => {
    await expectDamaged(
      changed("s16.wav", 32, le(6, 2)),
      "The fmt chunk gives 6 as the bytes of a frame, which its 2 for the channels and 16 for the bits of a sample do not make.",
    )
  })

  test("gives more valid bits of a sample than a sample takes", async () => {
    await expectDamaged(
      changed("s24-named.wav", 38, le(25, 2)),
      "The fmt chunk gives more valid bits of a sample, 25, than a sample takes, 24.",
    )
  })

  test("says its samples take more bytes than the file has, whatever its coding", async () => {
    await expectDamaged(
      changed("s16.wav", 40, le(129, 4)),
      "The samples are said to take 129 bytes, and the file has 128 after their start.",
    )
    await expectDamaged(
      changed("alaw.wav", 54, le(35, 4)),
      "The samples are said to take 35 bytes, and the file has 34 after their start.",
    )
    await expectDamaged(
      rf64(ds64(6), format(), chunk("data", [1, 0, 2, 0], NONE)),
      "The samples are said to take 6 bytes, and the file has 4 after their start.",
    )
  })

  test("says its samples take no bytes, and holds bytes after that", async () => {
    const follow =
      "The data chunk says it holds no bytes and bytes follow it, and two readers would not agree on whether those are samples."
    const empty = chunk("data", [])
    await expectDamaged(bytesOf(wav(format(), empty), [1, 0, 2, 0]), follow)
    await expectDamaged(bytesOf(wav(format(), empty), [1]), follow)
    await expectDamaged(wav(format(), empty, chunk("LIST", [1, 2, 3])), follow)
    await expectDamaged(wav(aLaw, empty, samples), follow)
  })

  test("holds samples that are no whole number of frames", async () => {
    await expectDamaged(
      changed("s16.wav", 40, le(127, 4)),
      "The samples take 127 bytes, which is no whole number of frames of 4.",
    )
  })

  test("became shorter while its header was read", async () => {
    const whole = wavFixture("s16.wav")
    const cut = { size: whole.length, read: sourceOfBytes(whole.subarray(0, 30)).read }
    await expectDamaged(cut, "The file became shorter while it was read.")
  })
})

describe("the lengths of an RF64 file", () => {
  test("stand in its first chunk", async () => {
    const notFirst = "The file is an RF64 file, and its first chunk is not the ds64 chunk that holds its lengths."
    await expectDamaged(rf64(format(), ds64(4), samples), notFirst)
    await expectDamaged(changed("rf64.wav", 12, "JUNK"), notFirst)
    await expectDamaged(bytesOf(rf64(), "ds64", [24, 0, 0]), INSIDE_START)
    await expectDamaged(rf64(), NO_DATA)
  })

  test("take at least 24 bytes of a chunk the file holds", async () => {
    await expectDamaged(
      rf64(chunk("ds64", new Uint8Array(23)), format(), samples),
      "The ds64 chunk has 23 bytes, fewer than the 24 its lengths take.",
    )
    await expectDamaged(rf64(chunk("ds64", new Uint8Array(24), 100)), PAST_END)
    expect(await read(rf64(ds64(4), format(), chunk("data", [1, 0, 2, 0], NONE)))).toMatchObject(two)
  })

  test("are ones a file can have", async () => {
    await expectDamaged(
      changed("rf64.wav", 28, [0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]),
      "The ds64 chunk gives a length of the samples that no file has.",
    )
  })

  test("are the ones its data chunk gives where that gives its own, whatever its coding", async () => {
    expect(await read(rf64(ds64(4), format(), samples))).toMatchObject(two)
    for (const [fmt, kept, own] of [
      [format(), 2, 4],
      [format(), 0, 4],
      [format(), 4, 0],
      [aLaw, 4, 2],
    ] as const) {
      await expectDamaged(
        rf64(ds64(kept), fmt, chunk("data", [1, 0, 2, 0], own)),
        `The data chunk says it holds ${own} bytes and the ds64 chunk ${kept}, and two readers would not agree on which of them counts.`,
      )
    }
  })

  test("may be none, with bytes after the data chunk", async () => {
    const none = rf64(ds64(0), format(), chunk("data", [], 0), chunk("LIST", [1, 2, 3]))
    expect(await read(none)).toMatchObject({ channels: 1, frames: 0 })
  })

  test("are not read from a later ds64 chunk, nor from any in a RIFF file", async () => {
    const long = chunk("data", [1, 0, 2, 0], NONE)
    expect(await read(rf64(ds64(4), ds64(2), format(), long))).toMatchObject(two)
    expect(await read(wav(format(), ds64(2), samples))).toMatchObject(two)
    expect(await read(wav(ds64(2), ds64(8), format(), samples))).toMatchObject(two)
    expect(await read(wav(chunk("ds64", [0]), format(), samples))).toMatchObject(two)
  })
})

describe("the chunks that follow the samples", () => {
  /** The sentence of a second chunk of samples, and a chunk that holds none. */
  const second =
    "A second data chunk follows the first, and two readers would not agree on which of them holds the samples."
  const list = chunk("LIST", [1, 2, 3])

  test("are passed over where none holds samples", async () => {
    expect(await read(wav(format(), samples, list))).toMatchObject(two)
    expect(await read(bytesOf(wav(format(), samples), [1, 2, 3]))).toMatchObject(two)
    expect(await read(wav(format(), samples, chunk("LIST", [0, 0], 100)))).toMatchObject(two)
  })

  test("are refused where one is a second data chunk, whatever the coding", async () => {
    await expectDamaged(wav(format(), samples, samples), second)
    await expectDamaged(wav(format(), samples, list, samples), second)
    await expectDamaged(rf64(ds64(4), format(), samples, samples), second)
    await expectDamaged(wav(format(), samples, chunk("data", [0, 0], 100)), second)
    await expectDamaged(bytesOf(wavFixture("alaw.wav"), samples), second)
  })

  test("start after the byte of padding samples of an odd length have", async () => {
    const odd = chunk("data", [1, 2, 3])
    await expectDamaged(wav(format(1, 8000, 8), odd, samples), second)
  })

  test("are walked up to 4,096 of them", async () => {
    expect(await read(wav(format(), samples, ...junk(4096)))).toMatchObject(two)
    await expectDamaged(wav(format(), samples, ...junk(4097)), "More than 4,096 chunks follow the samples.")
  })

  test("are none where the samples run to the end of the file, whatever letters they hold", async () => {
    const bytes = bytesOf("RIFF", le(NONE, 4), "WAVE", format(), "data", le(NONE, 4), [1, 0], samples)
    expect(await read(bytes)).toMatchObject({ frames: 7 })
  })
})

describe("a WAV past the limits of a read", () => {
  test("has more channels, or more samples a second", async () => {
    expect(await refusal(wav(format(9), chunk("data", new Uint8Array(18))))).toMatchObject({
      code: "invalid_argument",
      details: { limit_channels: 8 },
    })
    expect(await refusal(wav(format(1, 192_001), samples))).toMatchObject({
      code: "invalid_argument",
      details: { limit_sample_rate: 192_000 },
    })
  })

  test("has more samples over its channels, told by the header alone", async () => {
    const head = bytesOf("RIFF", le(NONE, 4), "WAVE", format(1, 8000, 8), "data", le(NONE, 4))
    expect(await readWavHeader(sparse(head.length + 2_000_000_000, { 0: head }))).toMatchObject({
      frames: 2_000_000_000,
    })
    expect(await refusal(sparse(head.length + 2_000_000_001, { 0: head }))).toMatchObject({
      code: "invalid_argument",
      details: { limit_samples: 2_000_000_000 },
    })
  })
})
