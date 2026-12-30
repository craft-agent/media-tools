import { describe, expect, test } from "bun:test"
import { hexPixels, pictureOf } from "../../pixels/pixels.testing"
import { parseHex } from "../hex"
import { CASES, expectedPicture, refusalFrom, sourcePicture, type Cases } from "./edit.testing"
import { fitted, mappingOf, scaledSize, type Fill, type Fit, type Place } from "./fit"

/** The fill a case writes. */
const fillOf = (fill: string): Fill => (fill === "transparent" ? fill : parseHex(fill))

/** The fit a case asks for. */
function fitOf(kept: Cases["fit"][number]): Fit {
  const { canvas, place } = kept
  switch (kept.mode) {
    case "contain":
      return { mode: kept.mode, canvas, place, fill: fillOf(kept.fill), rule: kept.rule }
    case "cover":
      return { mode: kept.mode, canvas, place, rule: kept.rule }
    case "pad":
      return { mode: kept.mode, canvas, place, fill: fillOf(kept.fill) }
  }
}

describe("how a picture comes onto its canvas", () => {
  test.each(
    CASES.mapping.map((kept) => {
      const { picture, canvas, mode, place } = kept
      const name = `${mode} of ${picture.width}x${picture.height} on ${canvas.width}x${canvas.height} at ${place}`
      return [name, kept] as const
    }),
  )("is as kept by %s", (_, kept) => {
    const { picture, canvas, mode, place } = kept
    if (kept.refused) {
      expect(refusalFrom(() => mappingOf(picture, canvas, mode, place)).details).toEqual({
        width: picture.width,
        height: picture.height,
        canvas_width: canvas.width,
        canvas_height: canvas.height,
      })
      return
    }
    const { scaled, x, y, filled, cut } = kept
    expect(mappingOf(picture, canvas, mode, place)).toEqual({ scaled, x, y, filled, cut })
  })

  test.each([
    [
      { width: 1000, height: 1 },
      { width: 10, height: 1 },
    ],
    [
      { width: 1, height: 1000 },
      { width: 1, height: 10 },
    ],
  ])("keeps a side of one pixel at least where containing would leave it none: %j", (thin, size) => {
    expect(scaledSize(thin, { width: 10, height: 10 }, "contain")).toEqual(size)
  })

  test.each([
    ["contain", { width: 13, height: 59 }],
    ["cover", { width: 13, height: 59 }],
  ] as const)("rounds a side that lies at a half away from zero, by %s", (mode, size) => {
    // 27 times 13 over 6 is 58.5, which a ratio taken first in floating point puts just under it.
    const canvas = mode === "contain" ? { width: 13, height: 60 } : { width: 13, height: 50 }
    expect(scaledSize({ width: 6, height: 27 }, canvas, mode)).toEqual(size)
  })

  test.each([
    ["middle", { left: 1, top: 1, right: 2, bottom: 2 }],
    ["top_left", { left: 0, top: 0, right: 3, bottom: 3 }],
    ["bottom_right", { left: 3, top: 3, right: 0, bottom: 0 }],
    ["left", { left: 0, top: 1, right: 3, bottom: 2 }],
    ["top", { left: 1, top: 0, right: 2, bottom: 3 }],
  ] as const)("gives an odd pixel left over by the place %s", (place: Place, filled) => {
    expect(mappingOf({ width: 2, height: 2 }, { width: 5, height: 5 }, "pad", place).filled).toEqual(filled)
  })
})

describe("a fitted picture", () => {
  test.each(CASES.fit.map((kept) => [kept.expected, kept] as const))("is %s", async (_, kept) => {
    const made = fitted(await sourcePicture(kept.source), fitOf(kept))
    expect(made.pixels).toEqual(expectedPicture(kept))
    expect(made.mapping).toEqual(kept.mapping)
  })

  test.each([
    ["transparent", "transparent" as const, "00000000"],
    ["a color", parseHex("#0a0b0c"), "0a0b0cff"],
  ])("by padding copies a pixel as stored and fills with %s", (_, fill, filled) => {
    const made = fitted(pictureOf(1, ["11223300"]), {
      mode: "pad",
      canvas: { width: 3, height: 1 },
      place: "middle",
      fill,
    })
    expect(hexPixels(made.pixels.data)).toEqual([filled, "11223300", filled])
  })

  test("by covering has nothing filled", async () => {
    const made = fitted(await sourcePicture("strip"), {
      mode: "cover",
      canvas: { width: 3, height: 4 },
      place: "middle",
      rule: "triangle",
    })
    expect(made.mapping.filled).toEqual({ left: 0, top: 0, right: 0, bottom: 0 })
    expect([made.pixels.width, made.pixels.height]).toEqual([3, 4])
  })
})
