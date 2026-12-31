import { describe, expect, test } from "bun:test"
import {
  CHANNEL_NAMES,
  SURROUND_WEIGHT,
  channelsOfLayout,
  channelsOfMask,
  layoutOfChannels,
  maskOfChannels,
  unnamedWeights,
  weightsOf,
  weightsOfSound,
  type ChannelName,
} from "./layouts"

/** The table as the layouts are listed, each word followed by its channels. */
const TABLE = `
mono FC | stereo FL FR | 2.1 FL FR LFE | 3.0 FL FR FC | 3.0(back) FL FR BC | 4.0 FL FR FC BC | quad FL FR BL BR
quad(side) FL FR SL SR | 3.1 FL FR FC LFE | 5.0 FL FR FC BL BR | 5.0(side) FL FR FC SL SR | 4.1 FL FR FC LFE BC
5.1 FL FR FC LFE BL BR | 5.1(side) FL FR FC LFE SL SR | 6.0 FL FR FC BC SL SR | 6.0(front) FL FR FLC FRC SL SR
3.1.2 FL FR FC LFE TFL TFR | hexagonal FL FR FC BL BR BC | 6.1 FL FR FC LFE BC SL SR | 6.1(back) FL FR FC LFE BL BR BC
6.1(front) FL FR LFE FLC FRC SL SR | 7.0 FL FR FC BL BR SL SR | 7.0(front) FL FR FC FLC FRC SL SR
7.1 FL FR FC LFE BL BR SL SR | 7.1(wide) FL FR FC LFE BL BR FLC FRC | 7.1(wide-side) FL FR FC LFE FLC FRC SL SR
5.1.2 FL FR FC LFE SL SR TFL TFR | 5.1.2(back) FL FR FC LFE BL BR TFL TFR | octagonal FL FR FC BL BR BC SL SR
cube FL FR BL BR TFL TFR TBL TBR | downmix DL DR | binaural BIL BIR
`

/** Each word of the table with its channels. */
const ROWS = TABLE.split(/[|\n]/)
  .map((row) => row.trim().split(" "))
  .filter(([word]) => word !== "")
  .map(([word, ...channels]) => [word!, channels as ChannelName[]] as const)

describe("the table of layouts", () => {
  test.each(ROWS)("gives %s its channels, and the word back from them", (word, channels) => {
    expect(channelsOfLayout(word)).toEqual(channels)
    expect(layoutOfChannels(channels)).toBe(word)
  })

  test("holds no row of more than 8 channels, of a channel twice or of a name that is none", () => {
    expect(ROWS).toHaveLength(32)
    for (const [word, channels] of ROWS) {
      expect([word, channels.length <= 8, new Set(channels).size]).toEqual([word, true, channels.length])
      for (const channel of channels) expect(CHANNEL_NAMES).toContain(channel)
    }
  })

  test.each(["unknown", "22.2", "", "toString", "6 channels"])("knows no %p", (word) => {
    expect(channelsOfLayout(word)).toBeUndefined()
  })

  test("gives no word to channels that are no row of it, or a row in another order", () => {
    expect(layoutOfChannels(["FL", "FR", "LFE", "BC"])).toBeUndefined()
    expect(layoutOfChannels(["FR", "FL"])).toBeUndefined()
    expect(layoutOfChannels([])).toBeUndefined()
  })
})

describe("the weights of the channels", () => {
  const S = SURROUND_WEIGHT

  test.each([
    ["5.1", [1, 1, 1, 0, S, S]],
    ["5.1(side)", [1, 1, 1, 0, S, S]],
    ["7.1", [1, 1, 1, 0, 1, 1, S, S]],
    ["quad", [1, 1, S, S]],
    ["6.1", [1, 1, 1, 0, 1, S, S]],
    ["2.1", [1, 1, 0]],
    ["5.1.2", [1, 1, 1, 0, S, S, 1, 1]],
    ["5.1.2(back)", [1, 1, 1, 0, S, S, 1, 1]],
    ["stereo", [1, 1]],
  ])("of %s", (word, weights) => {
    expect(weightsOf(channelsOfLayout(word)!)).toEqual(weights)
  })

  test("is 1.41 for a surround", () => {
    expect(SURROUND_WEIGHT).toBe(1.41)
  })

  test("take a back channel for a surround only where no side channel is named, one side being enough", () => {
    expect(weightsOf(["BL", "BR"])).toEqual([S, S])
    expect(weightsOf(["BL", "SL"])).toEqual([1, S])
    expect(weightsOf(["FL", "FR", "BL", "BR", "SR"])).toEqual([1, 1, 1, 1, S])
    expect(weightsOf(channelsOfMask(0x210, 2)!)).toEqual([1, S])
  })

  test("are 1 each for one or two channels that nothing names, and none for more", () => {
    expect([1, 2, 3, 6, 8].map(unnamedWeights)).toEqual([[1], [1, 1], undefined, undefined, undefined])
  })

  test("of a sound go by its names where it names its channels, and as of channels nothing names otherwise", () => {
    expect(weightsOfSound(["FL", "FR", "FC", "LFE", "BL", "BR"], 6)).toEqual([1, 1, 1, 0, S, S])
    expect(weightsOfSound(["BL", "BR"], 2)).toEqual([S, S])
    expect(weightsOfSound(undefined, 2)).toEqual([1, 1])
    expect(weightsOfSound(undefined, 6)).toBeUndefined()
  })
})

describe("the channels of a mask", () => {
  test.each([
    [0x3f, 6, "5.1"],
    [0x60f, 6, "5.1(side)"],
    [3, 2, "stereo"],
    [4, 1, "mono"],
  ])("%p of %p channels are those of %s", (mask, channels, word) => {
    expect(channelsOfMask(mask, channels)).toEqual(channelsOfLayout(word)!)
  })

  test("can be channels that no word names, which are weighed all the same", () => {
    const names = channelsOfMask(0x10b, 4)!
    expect(names).toEqual(["FL", "FR", "LFE", "BC"])
    expect(layoutOfChannels(names)).toBeUndefined()
    expect(weightsOf(names)).toEqual([1, 1, 0, 1])
  })

  test("are the 18 a mask can name, from its lowest bit", () => {
    const names = Array.from({ length: 18 }, (_, bit) => channelsOfMask(2 ** bit, 1)![0])
    expect(names).toEqual(CHANNEL_NAMES.slice(0, 18))
    expect(channelsOfMask(2 ** 18, 1)).toBeUndefined()
  })

  test.each([
    [3, 3],
    [0x40003, 3],
    [0, 2],
    [0x8000_0001, 2],
  ])("are none for %p of %p channels", (mask, channels) => {
    expect(channelsOfMask(mask, channels)).toBeUndefined()
  })
})

describe("the mask of channels", () => {
  test("is 0 where a sound names none", () => {
    expect(maskOfChannels(undefined)).toBe(0)
    expect(maskOfChannels([])).toBe(0)
  })

  test.each([
    [4, ["FC"]],
    [3, ["FL", "FR"]],
    [0x3f, channelsOfLayout("5.1")!],
    [0x60f, channelsOfLayout("5.1(side)")!],
    [0x63f, channelsOfLayout("7.1")!],
  ] as const)("is %p for %p", (mask, names) => {
    expect(maskOfChannels(names)).toBe(mask)
  })

  test.each([[["DL", "DR"]], [["BIL", "BIR"]], [["FR", "FL"]], [["FL", "FL"]]] as const)(
    "is 0 for %p, which a mask does not say",
    (names) => {
      expect(maskOfChannels(names)).toBe(0)
    },
  )

  test.each(ROWS.filter(([word]) => word !== "downmix" && word !== "binaural"))(
    "gives back the channels of %s",
    (_, channels) => {
      expect(channelsOfMask(maskOfChannels(channels), channels.length)).toEqual(channels)
    },
  )
})
