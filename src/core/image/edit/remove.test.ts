import { describe, expect, test } from "bun:test"
import { hexPixels, pictureOf } from "../../pixels/pixels.testing"
import { RGBA_BYTES, type Rgba } from "../../pixels/rgba"
import { parseHex } from "../hex"
import { CASES, expectedPicture, sourcePicture } from "./edit.testing"
import { removed, type RemovalWay } from "./remove"

/** The color the hand-written removals take. */
const GROUND = parseHex("#10c840")

/** The pixels the hand-written pictures are drawn with: the ground, the subject, a removed one and a clear one. */
const PENS: Readonly<Record<string, string>> = { g: "10c840ff", s: "c83c1eff", "-": "00000000", c: "11223300" }

/** A picture drawn row by row, a character of {@link PENS} a pixel. */
const drawn = (rows: readonly string[]) =>
  pictureOf(
    rows[0]!.length,
    [...rows.join("")].map((pen) => PENS[pen]!),
  )

/** What a removal of the ground gives of a picture. */
const cleared = (picture: Rgba, by: RemovalWay = "flood", tolerance = 0) =>
  removed(picture, { color: GROUND, tolerance, by })

/** A picture of the subject's color with the ground's at the places a test gives. */
function walled(width: number, height: number, ground: (x: number, y: number) => boolean): Rgba {
  const [wall, open] = [Uint8Array.of(200, 60, 30, 255), Uint8Array.of(16, 200, 64, 255)]
  const data = new Uint8Array(width * height * RGBA_BYTES)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.set(ground(x, y) ? open : wall, (y * width + x) * RGBA_BYTES)
  }
  return { width, height, data }
}

describe("a removal", () => {
  test.each(CASES.remove.map((kept) => [kept.expected, kept] as const))("is %s", async (_, kept) => {
    const { source, after, color, tolerance, by, expected, width, height, ...counts } = kept
    const picture =
      after === undefined ? await sourcePicture(source) : expectedPicture({ expected: after, width, height })
    const made = removed(picture, { color: parseHex(color), tolerance, by })
    expect(made.pixels).toEqual(expectedPicture({ expected, width, height }))
    expect(made.counts).toStrictEqual(counts)
  })
})

describe("a flood", () => {
  test("goes to four neighbors, so a line that runs aslant closes a pocket", () => {
    const made = cleared(drawn(["ggggg", "ggsgg", "gsgsg", "ggsgg", "ggggg"]))
    expect(made.pixels).toEqual(drawn(["-----", "--s--", "-sgs-", "--s--", "-----"]))
    expect(made.counts).toEqual({
      matched: 21,
      reached: 20,
      unreached: 1,
      unreached_box: { x: 2, y: 2, width: 1, height: 1 },
    })
  })

  test("does not reach a pixel that touches it at a corner alone", () => {
    const made = cleared(drawn(["gss", "sgs", "sss"]))
    expect(made.pixels).toEqual(drawn(["-ss", "sgs", "sss"]))
    expect(made.counts).toEqual({
      matched: 2,
      reached: 1,
      unreached: 1,
      unreached_box: { x: 1, y: 1, width: 1, height: 1 },
    })
  })

  test("starts at each of the four edges", () => {
    const made = cleared(drawn(["ssgss", "sssss", "gsgsg", "sssss", "ssgss"]))
    expect(made.pixels).toEqual(drawn(["ss-ss", "sssss", "-sgs-", "sssss", "ss-ss"]))
    expect(made.counts).toMatchObject({ matched: 5, reached: 4, unreached: 1 })
  })

  test.each([
    ["to the right", ["sgsss", "sgsgs", "sgsgs", "sgggs", "sssss"], ["s-sss", "s-s-s", "s-s-s", "s---s", "sssss"]],
    ["to the left", ["sssgs", "sgsgs", "sgsgs", "sgggs", "sssss"], ["sss-s", "s-s-s", "s-s-s", "s---s", "sssss"]],
  ])("goes down, %s and up again", (_, picture, expected) => {
    const made = cleared(drawn(picture))
    expect(made.pixels).toEqual(drawn(expected))
    expect(made.counts).toEqual({ matched: 8, reached: 8, unreached: 0 })
  })

  test("reaches every matching pixel of a picture one pixel wide, each of which lies on its edge", () => {
    const made = cleared(drawn(["g", "g", "s", "g", "s", "g"]))
    expect(made.pixels).toEqual(drawn(["-", "-", "s", "-", "s", "-"]))
    expect(made.counts).toEqual({ matched: 4, reached: 4, unreached: 0 })
  })

  test("passes through fully transparent pixels, which keep the color they store", () => {
    const made = cleared(drawn(["sssss", "cccgs", "sssss"]))
    expect(made.pixels).toEqual(drawn(["sssss", "ccc-s", "sssss"]))
    expect(made.counts).toEqual({ matched: 1, reached: 1, unreached: 0 })
  })

  test("goes down a path that winds through every other row of a large picture", () => {
    const [width, height] = [2_000, 2_000]
    // Inside a frame with one pixel open, every odd row is open, and each is joined to the next at alternating ends.
    const picture = walled(width, height, (x, y) => {
      if (y === 0) return x === 1
      if (x === 0 || x === width - 1 || y > height - 3) return false
      return y % 2 === 1 || x === (y % 4 === 2 ? width - 2 : 1)
    })
    // The entrance, `height / 2 - 1` rows of `width - 2` and `height / 2 - 2` joints: 1 + 999 * 1998 + 998.
    expect(cleared(picture).counts).toEqual({ matched: 1_997_001, reached: 1_997_001, unreached: 0 })
  })

  test("keeps every run it has yet to fill, of more runs than its stack first holds", () => {
    const [width, height] = [4_003, 5]
    // Inside a frame with one pixel open, a row with a tooth of two pixels under every other one.
    const picture = walled(width, height, (x, y) => {
      if (y === 0) return x === 1
      if (x === 0 || x === width - 1 || y === height - 1) return false
      return y === 1 || x % 2 === 1
    })
    // The entrance, a row of 4001 and 2001 teeth of 2.
    expect(cleared(picture).counts).toEqual({ matched: 8_004, reached: 8_004, unreached: 0 })
  })
})

describe("a removed pixel", () => {
  test("is a partly transparent one of the color too, and holds no color", () => {
    const made = cleared(pictureOf(2, ["10c84080", "c83c1eff"]))
    expect(hexPixels(made.pixels.data)).toEqual(["00000000", "c83c1eff"])
    expect(made.counts).toEqual({ matched: 1, reached: 1, unreached: 0 })
  })

  test.each<RemovalWay>(["flood", "key"])("is never a fully transparent one, by %s", (by) => {
    const made = cleared(pictureOf(3, ["10c84000", "11223300", "10c840ff"]), by)
    expect(hexPixels(made.pixels.data)).toEqual(["10c84000", "11223300", "00000000"])
    expect(made.counts).toEqual({ matched: 1, reached: 1, unreached: 0 })
  })

  test("is one a level off the color by a tolerance of 1, and not of 0", () => {
    const off = ["11c840ff", "0fc840ff", "10c940ff", "10c83fff", "10c842ff"]
    const exact = cleared(pictureOf(5, off))
    expect(hexPixels(exact.pixels.data)).toEqual(off)
    expect(exact.counts).toEqual({ matched: 0, reached: 0, unreached: 0 })
    const within = cleared(pictureOf(5, off), "flood", 1)
    expect(hexPixels(within.pixels.data)).toEqual(["00000000", "00000000", "00000000", "00000000", "10c842ff"])
    expect(within.counts).toEqual({ matched: 4, reached: 4, unreached: 0 })
  })

  test.each([
    ["10c840ff", "00000000", 1],
    ["c83c1eff", "c83c1eff", 0],
    ["11223300", "11223300", 0],
  ])("is the one pixel of a picture, %s, which is given as %s", (given, expected, count) => {
    const made = cleared(pictureOf(1, [given]))
    expect(hexPixels(made.pixels.data)).toEqual([expected])
    expect(made.counts).toEqual({ matched: count, reached: count, unreached: 0 })
  })

  test("is by key every one of the color, and by flood those reached, of the same counts", () => {
    const picture = drawn(["sssg", "sgss", "ssss"])
    const byFlood = cleared(picture)
    const byKey = cleared(picture, "key")
    expect(byFlood.pixels).toEqual(drawn(["sss-", "sgss", "ssss"]))
    expect(byKey.pixels).toEqual(drawn(["sss-", "s-ss", "ssss"]))
    const counts = { matched: 2, reached: 1, unreached: 1, unreached_box: { x: 1, y: 1, width: 1, height: 1 } }
    expect(byFlood.counts).toEqual(counts)
    expect(byKey.counts).toEqual(counts)
  })
})
