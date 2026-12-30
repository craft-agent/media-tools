import { describe, expect, test } from "bun:test"
import { pictureOf } from "../../pixels/pixels.testing"
import { cropped, trimmed } from "./crop"
import { CASES, expectedPicture, refusalFrom, sourcePicture } from "./edit.testing"

describe("a cropped picture", () => {
  test.each(CASES.crop.map((kept) => [kept.expected, kept] as const))("is %s", async (_, kept) => {
    expect(cropped(await sourcePicture(kept.source), kept.box)).toEqual(expectedPicture(kept))
  })

  test.each([
    ["is past the left edge", { x: -1, y: 0, width: 1, height: 1 }],
    ["is past the top edge", { x: 0, y: -1, width: 1, height: 1 }],
    ["is past the right edge", { x: 1, y: 0, width: 3, height: 1 }],
    ["is past the bottom edge", { x: 0, y: 1, width: 1, height: 2 }],
    ["has no width", { x: 0, y: 0, width: 0, height: 1 }],
    ["has no height", { x: 0, y: 0, width: 1, height: 0 }],
    ["is at a place that is not whole", { x: 0.5, y: 0, width: 1, height: 1 }],
    ["has a side that is not whole", { x: 0, y: 0, width: 1.5, height: 1 }],
  ])("is refused where its box %s", (_, box) => {
    const picture = pictureOf(3, Array<string>(6).fill("000000ff"))
    const refusal = refusalFrom(() => cropped(picture, box))
    expect(refusal.message).toBe("The box does not lie inside the picture, which is 3 by 2 pixels there.")
    expect(refusal.details).toEqual({ width: 3, height: 2 })
  })
})

describe("a trimmed picture", () => {
  test.each(CASES.trim.map((kept) => [kept.expected, kept] as const))("is %s", async (_, kept) => {
    const made = trimmed(await sourcePicture(kept.source), kept.at_least)
    expect(made).toEqual({ pixels: expectedPicture(kept), box: kept.box })
  })

  test.each([
    [
      "nothing shows",
      ["ffffff00", "00ff0000"],
      undefined,
      "Every pixel of the picture is fully transparent, so there is no box to trim it to.",
      1,
    ],
    [
      "nothing reaches the alpha asked",
      ["ffffff7f", "00ff0000"],
      128,
      "No pixel of the picture has an alpha of at least 128, so there is no box to trim it to.",
      128,
    ],
  ])("is refused where %s", (_, pixels, atLeast, message, at_least) => {
    const refusal = refusalFrom(() => trimmed(pictureOf(2, pixels), atLeast))
    expect([refusal.name, refusal.message, refusal.details]).toEqual(["EditRefusal", message, { at_least }])
  })
})
