import { describe, expect, test } from "bun:test"
import { cutDecimalOf } from "../decimal"
import { numbersFrom } from "../pixels/pixels.testing"
import { COLOR_COUNT, channelsOf, parseHex, rgbOf, type Rgb } from "./hex"
import { WEIGHTS_ADD_UP_TO, contrastOf, linearOf, luminanceOf, oneAt } from "./luminance"

/** The parts of one that a linear value is counted in before its decimals: 16,473 of them make one. */
const PARTS = 16_473n

/** The linear value of a channel, cut to 18 decimals. */
const cut = (channel: number) => linearOf(channel, 18).low / PARTS

/** The contrast of two colors as they are written. */
const contrast = (one: string, other: string) => contrastOf(parseHex(one), parseHex(other))

describe("the linear value of a channel", () => {
  test("is the value WCAG 2 gives, cut to 18 decimals", () => {
    // Each was worked out apart from the package, with 80 digits of decimal arithmetic.
    expect([0, 1, 10, 11, 12, 127, 128, 200, 254, 255].map((channel) => `${cut(channel)}`)).toEqual([
      "0",
      "303526983548837",
      "3035269835488374",
      "3346535763899158",
      "3676507324047434",
      "212230757414055095",
      "215860500113899163",
      "577580440429650479",
      "991102097113829699",
      "1000000000000000000",
    ])
  })

  test("is a whole number of parts where it is divided alone, and for the largest channel, which is one", () => {
    for (let channel = 0; channel <= 10; channel++) {
      const { low, high } = linearOf(channel, 18)
      // c / 255 / 12.92 is 5 c over 16,473.
      expect([channel, low, high]).toEqual([channel, 5n * BigInt(channel) * 10n ** 18n, low])
    }
    expect(linearOf(255, 18)).toEqual({ low: oneAt(18), high: oneAt(18) })
    expect(linearOf(255, 40)).toEqual({ low: oneAt(40), high: oneAt(40) })
  })

  test.each([18, 40])("lies between its bounds, which are one part apart, at %d decimals", (digits) => {
    const one = oneAt(digits)
    for (let channel = 11; channel < 255; channel++) {
      // ((c / 255 + 0.055) / 1.055) to the power 12, as a fraction of whole numbers.
      const powered = (1000n * BigInt(channel) + 55n * 255n) ** 12n * one ** 5n
      const over = (1055n * 255n) ** 12n
      const { low, high } = linearOf(channel, digits)
      expect([channel, high - low]).toEqual([channel, 1n])
      expect([channel, low ** 5n * over < powered, high ** 5n * over > powered]).toEqual([channel, true, true])
    }
  })

  test("grows with the channel, from none to one", () => {
    for (let channel = 1; channel <= 255; channel++) {
      expect([channel, linearOf(channel, 18).low > linearOf(channel - 1, 18).high]).toEqual([channel, true])
    }
    expect(linearOf(0, 18)).toEqual({ low: 0n, high: 0n })
  })

  test("is within the last digits of the power a runtime takes", () => {
    for (let channel = 0; channel <= 255; channel++) {
      const level = channel / 255
      const approximate = level <= 0.04045 ? level / 12.92 : ((level + 0.055) / 1.055) ** 2.4
      expect(Math.abs(Number(cut(channel)) / 1e18 - approximate)).toBeLessThan(1e-15)
    }
  })
})

describe("the luminance of a color", () => {
  /** The luminance of white at 18 decimals, in the parts a luminance is counted in. */
  const white = WEIGHTS_ADD_UP_TO * oneAt(18)

  test("is 0.2126 of its red, 0.7152 of its green and 0.0722 of its blue", () => {
    const exactly = (parts: bigint) => ({ low: parts, high: parts })
    expect(luminanceOf(parseHex("#ff0000"), 18)).toEqual(exactly((white * 2126n) / 10_000n))
    expect(luminanceOf(parseHex("#00ff00"), 18)).toEqual(exactly((white * 7152n) / 10_000n))
    expect(luminanceOf(parseHex("#0000ff"), 18)).toEqual(exactly((white * 722n) / 10_000n))
    expect(luminanceOf(parseHex("#000000"), 18)).toEqual(exactly(0n))
    expect(luminanceOf(parseHex("#ffffff"), 18)).toEqual(exactly(white))
  })

  test("is bounded as far apart as the parts of its channels that are not exact", () => {
    // Red and blue take the power and green is one: 2,126 and 722 parts between the bounds.
    const { low, high } = luminanceOf(parseHex("#80ff80"), 18)
    expect(high - low).toBe(2126n + 722n)
  })
})

describe("the contrast of two colors", () => {
  test("is 21 of black and white, and 1 of a color and itself", () => {
    expect(contrast("#000000", "#ffffff")).toBe(21)
    expect(contrast("#c85028", "#c85028")).toBe(1)
  })

  test("is the ratio WCAG 2 defines, cut to three decimals", () => {
    // Each was worked out apart from the package, with 80 digits of decimal arithmetic.
    expect(contrast("#777777", "#ffffff")).toBe(4.478)
    expect(contrast("#767676", "#ffffff")).toBe(4.542)
    expect(contrast("#ff0000", "#ffffff")).toBe(3.998)
    expect(contrast("#0000ff", "#ffffff")).toBe(8.592)
    expect(contrast("#00ff00", "#000000")).toBe(15.304)
    expect(contrast("#949494", "#ffffff")).toBe(3.033)
    expect(contrast("#959595", "#ffffff")).toBe(2.995)
  })

  test("is cut and never rounded up, so that it does not read as a ratio it does not reach", () => {
    // 4.5317, 4.6339 and 1.0058, each with more digits after it.
    expect(contrast("#c85028", "#ffffff")).toBe(4.531)
    expect(contrast("#c85028", "#000000")).toBe(4.633)
    expect(contrast("#0a0a0a", "#0b0b0b")).toBe(1.005)
    // Both colors are divided alone, and their ratio is 870,441 over 858,000: 1.0145 exactly.
    expect(contrast("#080a07", "#000906")).toBe(1.014)
    expect(contrast("#000906", "#080a07")).toBe(1.014)
  })

  test("is not cut below a ratio that is a whole number of thousandths", () => {
    // Each pair is divided alone, and its ratio ends at the third decimal: bounded from below alone, it would read
    // as a thousandth less.
    expect(contrast("#020a08", "#030001")).toBe(1.045)
    expect(contrast("#090801", "#020009")).toBe(1.04)
    expect(contrast("#060607", "#060002")).toBe(1.028)
  })

  test("is the exact ratio's for every pair of colors that are divided alone", () => {
    // A luminance of such a color is a whole number of parts of 16,473 times 10,000: no power is taken.
    const parts = (color: Rgb) => {
      const [red, green, blue] = channelsOf(color)
      return BigInt((2126 * red + 7152 * green + 722 * blue) * 5)
    }
    const raisedBy = (PARTS * 10_000n) / 20n
    const colors: Rgb[] = []
    for (let red = 0; red <= 10; red += 2) {
      for (let green = 0; green <= 10; green++)
        for (let blue = 0; blue <= 10; blue += 5) colors.push(rgbOf(red, green, blue))
    }
    for (const one of colors) {
      for (const other of colors) {
        const [lighter, darker] = parts(one) >= parts(other) ? [parts(one), parts(other)] : [parts(other), parts(one)]
        expect([one, other, contrastOf(one, other)]).toEqual([
          one,
          other,
          cutDecimalOf(lighter + raisedBy, darker + raisedBy, 3),
        ])
      }
    }
  })

  test("is the same whichever of the two is given first", () => {
    for (const [one, other] of [
      ["#777777", "#ffffff"],
      ["#00ff00", "#0000ff"],
      ["#123456", "#fedcba"],
    ] as const) {
      expect(contrast(one, other)).toBe(contrast(other, one))
    }
  })

  test("is from 1 to 21 for every pair of grays", () => {
    for (let channel = 0; channel <= 255; channel += 5) {
      const ratio = contrastOf(rgbOf(channel, channel, channel), rgbOf(255 - channel, 255 - channel, 255 - channel))
      expect(ratio >= 1 && ratio <= 21).toBe(true)
    }
  })
})

describe("a ratio whose bounds do not round to one number", () => {
  /** A pair whose ratio, bounded with no decimal, may be 4.541 or 4.542. */
  const [gray, white] = [parseHex("#767676"), parseHex("#ffffff")]

  test("is taken again with more decimals, until they do", () => {
    expect(contrastOf(gray, white, [0, 18])).toBe(4.542)
    expect(contrastOf(gray, white, [0, 1])).toBe(4.542)
  })

  test("is the lower of the two where no more decimals are given", () => {
    expect(contrastOf(gray, white, [0])).toBe(4.541)
  })

  test("is settled at 18 decimals for a thousand pairs of colors", () => {
    const next = numbersFrom(7)
    for (let pair = 0; pair < 1_000; pair++) {
      const [one, other] = [next() % COLOR_COUNT, next() % COLOR_COUNT]
      expect([one, other, contrastOf(one, other, [18])]).toEqual([one, other, contrastOf(one, other, [18, 40])])
    }
  })
})
