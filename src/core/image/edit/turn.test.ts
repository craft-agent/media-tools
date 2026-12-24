import { describe, expect, test } from "bun:test"
import { hexPixels, pictureOf } from "../../pixels/pixels.testing"
import { CASES, expectedPicture, sourcePicture } from "./edit.testing"
import { shown } from "./turn"

/** Six pixels, each another, by a letter. The stored picture is `ab`, `cd`, `ef`. */
const LETTERS: Readonly<Record<string, string>> = {
  a: "0a000000",
  b: "0b000040",
  c: "0c000080",
  d: "0d0000c0",
  e: "0e0000fe",
  f: "0f0000ff",
}

/** The pixels the letters name. */
const lettered = (letters: string) => [...letters].map((letter) => LETTERS[letter])

describe("a picture as it is shown", () => {
  test.each(CASES.turn.map((kept) => [kept.expected, kept] as const))("is %s", async (_, kept) => {
    const { mirror, turn } = kept
    expect(shown(await sourcePicture(kept.source), { mirror, turn })).toEqual(expectedPicture(kept))
  })

  test.each([
    [false, 0, "abcdef"],
    [false, 90, "ecafdb"],
    [false, 180, "fedcba"],
    [false, 270, "bdface"],
    [true, 0, "badcfe"],
    [true, 90, "fdbeca"],
    [true, 180, "efcdab"],
    [true, 270, "acebdf"],
  ] as const)("is, mirrored %p and turned by %i degrees, %s", (mirror, turn, letters) => {
    const stored = pictureOf(2, lettered("abcdef"))
    const made = shown(stored, { mirror, turn })
    expect(hexPixels(made.data)).toEqual(lettered(letters))
    // A quarter turn swaps the sides of the picture, which is 2 by 3 as stored.
    expect([made.width, made.height]).toEqual(turn === 90 || turn === 270 ? [3, 2] : [2, 3])
    expect(made.data).not.toBe(stored.data)
  })
})
