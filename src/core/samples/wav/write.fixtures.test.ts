import { describe, expect, test } from "bun:test"
import { maskOfChannels, type ChannelName } from "../../audio/layouts"
import { bytesOfContent, keptFloats, samplesOfWav, wavFixture, writtenCases } from "../samples.testing"
import { storedOf, writtenWav } from "./write"

const CASES = writtenCases().map((each) => [each.name, each] as const)

describe("the WAV the package writes, against files another writer made", () => {
  test("is held to 22 cases", () => {
    expect(CASES).toHaveLength(22)
  })

  test.each(CASES)("is the expected file, byte for byte: %s", async (_, each) => {
    const { rate, channels, names, store } = each
    const samples = keptFloats(each.samples)
    const mask = maskOfChannels(names as ChannelName[] | undefined)
    const written = await writtenWav({ rate, channels, mask, samples }, store)
    const bytes = await bytesOfContent(written.content)
    const expected = wavFixture(each.expected)
    expect(bytes).toEqual(expected)
    expect([written.size, written.frames]).toEqual([expected.length, samples.length / channels])
  })

  test.each(CASES)("is read to what the store holds of the kept samples: %s", async (_, each) => {
    const read = await samplesOfWav(wavFixture(each.expected))
    const stored = [...keptFloats(each.samples)].map((sample) => storedOf(sample, each.store))
    expect(read).toHaveLength(stored.length)
    expect(stored.findIndex((sample, index) => !Object.is(sample, read[index]))).toBe(-1)
  })
})
