import { describe, expect, test } from "bun:test"
import { hexPixels, pictureOf } from "../../pixels/pixels.testing"
import { parseHex } from "../hex"
import { CASES, expectedPicture, sourcePicture } from "./edit.testing"
import { flattened } from "./flatten"

describe("a flattened picture", () => {
  test.each(CASES.flatten.map((kept) => [kept.expected, kept] as const))("is %s", async (_, kept) => {
    expect(flattened(await sourcePicture(kept.source), parseHex(kept.color))).toEqual(expectedPicture(kept))
  })

  test.each([
    ["keeps the color of an opaque pixel", "0a141eff", "#c8c8c8", "0a141eff"],
    ["gives the color laid under a fully transparent pixel", "0a141e00", "#c8c9ca", "c8c9caff"],
    ["mixes by the alpha", "ffffff80", "#000000", "808080ff"],
    // 128 of 255 is just over a half of a level, and 127 of 255 just under: no pixel comes out at a half itself.
    ["rounds what is over a half up", "01010180", "#000000", "010101ff"],
    ["rounds what is under a half down", "0101017f", "#000000", "000000ff"],
  ])("%s", (_, pixel, color, made) => {
    expect(hexPixels(flattened(pictureOf(1, [pixel]), parseHex(color)).data)).toEqual([made])
  })
})
