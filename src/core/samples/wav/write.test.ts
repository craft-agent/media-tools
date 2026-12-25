import { describe, expect, test } from "bun:test"
import { ToolError, isAbortError } from "../../errors"
import { bytesOf, le } from "../../file/file.testing"
import { sourceOfBytes } from "../../file/source"
import { MAX_SAMPLE_MAGNITUDE, MAX_WRITTEN_SAMPLES } from "../limits"
import { bytesOfContent, keptFloats, piecesOf, samplesOfWav, wavFixture } from "../samples.testing"
import { FULL_SCALE_24, type WavHeader } from "../wav"
import { heldToSound, storedOf, writtenWav, type WavSound, type WrittenStore } from "./write"

const S16: WrittenStore = { numbers: "whole", bits: 16 }
const S24: WrittenStore = { numbers: "whole", bits: 24 }
const F32: WrittenStore = { numbers: "floating" }

/** A sound of one channel at 8,000 samples a second that names no channel, with what a test says of it. */
function soundOf(samples: readonly number[] | Float64Array, rest: Partial<WavSound> = {}): WavSound {
  return { rate: 8000, channels: 1, mask: 0, samples: new Float64Array(samples), ...rest }
}

/** So many samples of 24 bits, no two neighbours alike. */
function patternOf(count: number): Float64Array {
  return Float64Array.from(
    { length: count },
    (_, i) => (((i * 7919) % (2 * FULL_SCALE_24)) - FULL_SCALE_24) / FULL_SCALE_24,
  )
}

/** What a call throws. */
function thrownBy(call: () => unknown): unknown {
  try {
    call()
  } catch (error) {
    return error
  }
}

describe("what a store holds of a sample", () => {
  test.each([
    [1, 32_767 / 32_768],
    [-1, -1],
    [0.5 / 32_768, 1 / 32_768],
    [-0.5 / 32_768, -1 / 32_768],
    [2.5 / 32_768, 3 / 32_768],
    [-2.5 / 32_768, -3 / 32_768],
    [0.49999999999999994 / 32_768, 0],
    [-0, 0],
    [-0.4 / 32_768, 0],
    [32_767.5 / 32_768, 32_767 / 32_768],
  ])("of 16 bits, %p is %p", (sample, stored) => {
    expect(Object.is(storedOf(sample, S16), stored)).toBe(true)
  })

  test("of 24 bits, full scale is a step under it", () => {
    expect(storedOf(1, S24)).toBe(8_388_607 / 8_388_608)
  })

  test("of floating point, is the nearest number that format has, with its sign", () => {
    expect(storedOf(0.1, F32)).toBe(Math.fround(0.1))
    expect(Object.is(storedOf(-0, F32), -0)).toBe(true)
    expect(storedOf(MAX_SAMPLE_MAGNITUDE, F32)).toBe(MAX_SAMPLE_MAGNITUDE)
  })

  test.each([
    ["16 bits", S16, 32_768],
    ["24 bits", S24, 8_388_608],
  ])("is none of %s for a sample past full scale, or no number", (_, store, scale) => {
    // The smallest step past full scale rounds to it, and is past it all the same.
    for (const sample of [1.0000000000000002, -1.0000000000000002, 1 + 0.5 / scale, -1 - 0.5 / scale, NaN, Infinity]) {
      expect(thrownBy(() => storedOf(sample, store))).toMatchObject({ code: "internal_error" })
    }
  })

  // 3.4028235e38 is past the bound and still rounds to the largest number of 32 bits.
  test.each([NaN, Infinity, -Infinity, Number.MAX_VALUE, 3.4028235e38])(
    "is none of floating point for %p",
    (sample) => {
      expect(thrownBy(() => storedOf(sample, F32))).toMatchObject({ code: "internal_error" })
    },
  )
})

describe("a sound no WAV is written of", () => {
  const eight = { numbers: "whole", bits: 8 } as unknown as WrittenStore

  test.each([
    ["a rate of 0", soundOf([0], { rate: 0 }), S16],
    ["a rate of 192,001", soundOf([0], { rate: 192_001 }), S16],
    ["a rate of 44100.5", soundOf([0], { rate: 44_100.5 }), S16],
    ["no channel", soundOf([0], { channels: 0 }), S16],
    ["9 channels", soundOf(new Float64Array(9), { channels: 9 }), S16],
    ["no sample", soundOf([]), S16],
    ["3 samples of 2 channels", soundOf([0, 0, 0], { channels: 2 }), S16],
    ["a mask of two bits for one channel", soundOf([0], { mask: 0x3 }), S16],
    ["a mask with bit 18", soundOf([0], { mask: 2 ** 18 }), S16],
    ["a mask of -1", soundOf([0], { mask: -1 }), S16],
    ["a store of 8 bits", soundOf([0]), eight],
    ["a sample of 1.5 for 16 bits", soundOf([1.5]), S16],
    ["no number for floating point", soundOf([NaN]), F32],
  ])("is a tool's mistake: %s", async (_, sound, store) => {
    await expect(writtenWav(sound, store)).rejects.toMatchObject({ code: "internal_error" })
  })

  test.each([
    [1.5, S16],
    [NaN, F32],
  ])("says that a sample of %p is the tool's mistake, not the package's", async (sample, store) => {
    await expect(writtenWav(soundOf([sample]), store)).rejects.toMatchObject({
      code: "internal_error",
      message: expect.stringMatching(/^(?!A WAV the package wrote).*a tool refuses it first\.$/),
    })
  })

  test("is refused as too long by its length alone, before a sample is touched", async () => {
    const samples = { length: MAX_WRITTEN_SAMPLES + 2 } as unknown as Float64Array
    await expect(writtenWav({ rate: 8000, channels: 2, mask: 0, samples }, S16)).rejects.toMatchObject({
      code: "invalid_argument",
      details: { limit_samples: MAX_WRITTEN_SAMPLES },
    })
  })
})

describe("the bytes of a written WAV", () => {
  test.each([
    ["24 bits", S24, 1, 400_000, [68, 1_048_575, 151_425]],
    ["floating point", F32, 2, 150_000, [58, 1_048_576, 151_424]],
    ["24 bits, the samples filling their read", S24, 1, 349_525, [68, 1_048_575, 1]],
    ["24 bits, the byte of padding with the samples", S24, 1, 3, [68, 10]],
    ["24 bits in frames of two samples, which a read cuts between", S24, 2, 200_000, [68, 1_048_572, 151_428]],
  ])("come as the header, then whole frames: %s", async (_, store, channels, frames, lengths) => {
    const samples = patternOf(frames * channels)
    const written = await writtenWav(soundOf(samples, { channels }), store)
    const pieces = await piecesOf(written.content)
    expect(pieces.map((piece) => piece.length)).toEqual(lengths)
    const read = await samplesOfWav(await bytesOfContent(written.content))
    expect(read).toHaveLength(samples.length)
    expect(read.findIndex((sample, index) => !Object.is(sample, samples[index]))).toBe(-1)
  })

  test("give the byte of padding alone where the last samples fill their read", async () => {
    const written = await writtenWav(soundOf(patternOf(349_525)), S24)
    expect((await piecesOf(written.content)).at(-1)).toEqual(new Uint8Array(1))
  })

  test("are the same each time they are gone through", async () => {
    const written = await writtenWav(soundOf([0.5, -0.25, 1]), S16)
    expect(await bytesOfContent(written.content)).toEqual(await bytesOfContent(written.content))
  })

  test("end with a byte of 0 where the samples are odd in number, which the length of the file counts", async () => {
    const written = await writtenWav(soundOf([0.5, -0.5, 0.25]), S24)
    const bytes = await bytesOfContent(written.content)
    expect([written.size, bytes.length, bytes.at(-1)]).toEqual([68 + 9 + 1, written.size, 0])
    expect([...bytes.subarray(4, 8)]).toEqual(le(written.size - 8, 4))
  })
})

describe("the samples read back of a written WAV", () => {
  const kept = wavFixture("s24-named.wav")
  const named = soundOf(keptFloats("expected/s24-named.wav.f64"), { rate: 48_000, channels: 2, mask: 0x3 })

  test("are handed on in pieces of whole frames, each as the store holds it, with the header that was read", async () => {
    const samples = patternOf(600_000)
    const taken: number[] = []
    const lengths: number[] = []
    let header: WavHeader | undefined
    await writtenWav(soundOf(samples, { rate: 44_100, channels: 2, mask: 0x3 }), S16, undefined, (read) => {
      header = read
      return (piece) => {
        lengths.push(piece.length)
        for (const sample of piece) taken.push(sample)
      }
    })
    expect(header).toMatchObject({ rate: 44_100, channels: 2, frames: 300_000, store: S16 })
    expect([lengths.length, lengths.every((length) => length % 2 === 0)]).toEqual([2, true])
    expect(taken).toHaveLength(samples.length)
    expect(taken.findIndex((sample, index) => !Object.is(sample, storedOf(samples[index]!, S16)))).toBe(-1)
  })

  test("are handed to a taker made once", async () => {
    let made = 0
    await writtenWav(soundOf(patternOf(600_000), { channels: 2 }), S16, undefined, () => {
      made++
      return () => {}
    })
    expect(made).toBe(1)
  })

  test("are handed on from a sample that is another on to no one", async () => {
    const bytes = kept.slice()
    bytes[68] = bytes[68]! ^ 1
    let pieces = 0
    const held = heldToSound(sourceOfBytes(bytes), named, S24, undefined, () => () => void pieces++)
    await expect(held).rejects.toMatchObject({ code: "internal_error" })
    expect(pieces).toBe(0)
  })

  test("have no taker made where the header is not the sound's", async () => {
    const bytes = kept.slice()
    bytes.set(le(44_100, 4), 24)
    let made = 0
    const held = heldToSound(sourceOfBytes(bytes), named, S24, undefined, () => {
      made++
      return () => {}
    })
    await expect(held).rejects.toMatchObject({ code: "internal_error" })
    expect(made).toBe(0)
  })

  test("pass on what the taker throws, and what making it throws, as it is", async () => {
    const refusal = new ToolError("invalid_argument", "The sound holds nothing a meter takes.")
    const throwing = () => {
      throw refusal
    }
    await expect(writtenWav(soundOf([0.5]), S16, undefined, () => throwing)).rejects.toBe(refusal)
    await expect(writtenWav(soundOf([0.5]), S16, undefined, throwing)).rejects.toBe(refusal)
  })
})

describe("a call that was stopped", () => {
  test("writes nothing and reads no sample", async () => {
    let asked = 0
    const sound: WavSound = {
      rate: 8000,
      channels: 1,
      mask: 0,
      get samples() {
        asked++
        return new Float64Array(1)
      },
    }
    const thrown = await writtenWav(sound, S16, AbortSignal.abort()).catch((error: unknown) => error)
    expect([isAbortError(thrown), asked]).toEqual([true, 0])
  })

  test("gives no more of a content", async () => {
    const call = new AbortController()
    const written = await writtenWav(soundOf([0.5]), S16, call.signal)
    call.abort()
    const thrown = await piecesOf(written.content).catch((error: unknown) => error)
    expect(isAbortError(thrown)).toBe(true)
  })

  test("gives no more of a content between two of its pieces", async () => {
    const call = new AbortController()
    const written = await writtenWav(soundOf(patternOf(800_000)), S24, call.signal)
    const pieces = written.content[Symbol.asyncIterator]()
    expect([(await pieces.next()).value.length, (await pieces.next()).value.length]).toEqual([68, 1_048_575])
    call.abort()
    const thrown = await pieces.next().catch((error: unknown) => error)
    expect(isAbortError(thrown)).toBe(true)
  })

  test("is stopped during the read-back", async () => {
    const call = new AbortController()
    const sound = soundOf(new Float64Array(4_000_000), { channels: 2 })
    const thrown = writtenWav(sound, F32, call.signal).catch((error: unknown) => error)
    setImmediate(() => call.abort())
    expect(isAbortError(await thrown)).toBe(true)
  })

  test("is not held to its sound", async () => {
    const bytes = sourceOfBytes(wavFixture("s24-named.wav"))
    const sound = soundOf(keptFloats("expected/s24-named.wav.f64"), { rate: 48_000, channels: 2, mask: 0x3 })
    const thrown = await heldToSound(bytes, sound, S24, AbortSignal.abort()).catch((error: unknown) => error)
    expect(isAbortError(thrown)).toBe(true)
  })
})

describe("the bytes of a WAV held to a sound", () => {
  const samples = keptFloats("expected/s24-named.wav.f64")
  const sound = soundOf(samples, { rate: 48_000, channels: 2, mask: 0x3 })
  const kept = wavFixture("s24-named.wav")

  /** The kept file with these bytes at this place. */
  function changed(at: number, bytes: readonly number[]): Uint8Array {
    const copy = kept.slice()
    copy.set(bytes, at)
    return copy
  }

  /** The mistake of a read-back that says this of what differs. */
  function mistakeNaming(what: string) {
    const start = "^A WAV the package wrote does not read back as the sound that went in: "
    return { code: "internal_error", message: expect.stringMatching(new RegExp(`${start}.*${what}.*\\.$`)) }
  }

  const mistake = mistakeNaming("")

  test("are those of the sound", async () => {
    await expect(heldToSound(sourceOfBytes(kept), sound, S24)).resolves.toBeUndefined()
  })

  test.each([
    ["one byte of a sample", changed(68, [kept[68]! ^ 1])],
    ["the rate in the header", changed(24, le(44_100, 4))],
    ["the mask in the header", changed(40, le(0x30, 4))],
    ["the last two bytes cut off", kept.subarray(0, kept.length - 2)],
  ])("are not, with another %s", async (_, bytes) => {
    await expect(heldToSound(sourceOfBytes(bytes), sound, S24)).rejects.toMatchObject(mistake)
  })

  test("are not those of a sound of one frame more", async () => {
    const longer = { ...sound, samples: new Float64Array([...samples, 0, 0]) }
    await expect(heldToSound(sourceOfBytes(kept), longer, S24)).rejects.toMatchObject(mistake)
  })

  test("are not in the named form for a sound that takes the plain one", async () => {
    const named = wavFixture("written/s16-back-pair.wav")
    named.set(le(0, 4), 40)
    const plain = soundOf(keptFloats("expected/s16.wav.f64"), { rate: 44_100, channels: 2 })
    await expect(heldToSound(sourceOfBytes(named), plain, S16)).rejects.toMatchObject(
      mistakeNaming("the start of the samples"),
    )
  })

  test("are not of 24 bits where only 20 of them are valid", async () => {
    const bytes = sourceOfBytes(wavFixture("s20-in-24.wav"))
    const whole = soundOf(keptFloats("expected/s20-in-24.wav.f64"), { rate: 96_000, channels: 2, mask: 0x3 })
    await expect(heldToSound(bytes, whole, S24)).rejects.toMatchObject(mistakeNaming("valid bits"))
  })

  test("tell the two zeros of floating point apart", async () => {
    const written = await writtenWav(soundOf([-0]), F32)
    const source = sourceOfBytes(await bytesOfContent(written.content))
    await expect(heldToSound(source, soundOf([-0]), F32)).resolves.toBeUndefined()
    await expect(heldToSound(source, soundOf([0]), F32)).rejects.toMatchObject(mistake)
  })

  test.each([
    ["another length of the file in its header", changed(4, le(kept.length, 4)), "gives of itself"],
    ["other bytes a second", changed(28, le(1, 4)), "bytes a second"],
    ["a byte after the samples", bytesOf(kept, 0), "length of the file"],
    ["a chunk after the samples", bytesOf(kept, "LIST", le(4, 4), le(0, 4)), "length of the file"],
  ])("are not, with %s", async (_, bytes, what) => {
    await expect(heldToSound(sourceOfBytes(bytes), sound, S24)).rejects.toMatchObject(mistakeNaming(what))
  })

  const floating = soundOf(keptFloats("expected/f32.wav.f64"), { rate: 48_000, channels: 2 })
  const odd = soundOf(keptFloats("written/mono-24.f64"))

  /** A kept file of `written/` with these bytes at this place; a place under 0 is counted from its end. */
  function writtenWith(name: string, at: number, bytes: ArrayLike<number>): Uint8Array {
    const copy = wavFixture(`written/${name}`)
    copy.set(bytes, at < 0 ? copy.length + at : at)
    return copy
  }

  test.each([
    ["another count in its fact chunk", writtenWith("f32.wav", 46, le(1, 4)), floating, F32, "frames of its fact"],
    ["no fact chunk", writtenWith("f32.wav", 38, bytesOf("JUNK")), floating, F32, "not the fact chunk"],
    ["a byte of padding that is not 0", writtenWith("s24-mono-odd.wav", -1, [0xff]), odd, S24, "padding is not 0"],
    ["no byte of padding", wavFixture("written/s24-mono-odd.wav").subarray(0, -1), odd, S24, "length of the file"],
  ])("are not, with %s", async (_, bytes, of, store, what) => {
    await expect(heldToSound(sourceOfBytes(bytes), of, store)).rejects.toMatchObject(mistakeNaming(what))
  })
})
