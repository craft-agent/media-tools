import { describe, expect, test } from "bun:test"
import { isToolError } from "../../errors"
import { expectedFrame, frameLayout, framePlanes, FRAMES, hexPixels } from "../pixels.testing"
import { rgbaOf } from "./convert"
import { frameBytes } from "./layouts"

/** The pixels of a frame of a layout, each as eight hexadecimal digits. */
function pixels(name: string, width: number, height: number, stored: number[]): string[] {
  return hexPixels(rgbaOf(Uint8Array.from(stored), frameLayout(name), width, height))
}

describe("a frame as pixels", () => {
  test.each(FRAMES)("is what must come of the planes of %s", (name) => {
    const { layout, planes } = framePlanes(name)
    expect(rgbaOf(planes, frameLayout(layout), 21, 13)).toEqual(expectedFrame(name))
  })

  test.each([
    ["gray", [5, 200], ["050505ff", "c8c8c8ff"]],
    ["argb", [4, 1, 2, 3, 8, 5, 6, 7], ["01020304", "05060708"]],
    ["bgra", [3, 2, 1, 4, 7, 6, 5, 8], ["01020304", "05060708"]],
    ["gbrap", [2, 6, 3, 7, 1, 5, 4, 8], ["01020304", "05060708"]],
  ])("puts the channels of %s in their places", (name, stored, expected) => {
    expect(pixels(name, 2, 1, stored)).toEqual(expected)
  })

  test("takes the alpha of a pixel from the plane of alpha", () => {
    const stored = [16, 235, 81, 81, 128, 128, 0, 64, 128, 255]
    expect(pixels("yuva420p", 2, 2, stored)).toEqual(["00000000", "ffffff40", "4c4c4c80", "4c4c4cff"])
  })

  test.each(["argb", "bgra"])("is the frame itself for %s", (name) => {
    const frame = Uint8Array.of(1, 2, 3, 4)
    expect(rgbaOf(frame, frameLayout(name), 1, 1)).toBe(frame)
  })

  test.each([
    ["gray", 4],
    ["gbrap", 16],
    ["yuvj444p", 12],
    ["yuvj422p", 8],
    ["yuvj420p", 6],
    ["yuv420p", 6],
    ["yuva420p", 10],
  ])("is a new array for %s, whose frame is left as it was", (name, length) => {
    const layout = frameLayout(name)
    const frame = Uint8Array.from({ length: frameBytes(layout, 2, 2) }, (_, index) => index * 17)
    expect(frame).toHaveLength(length)
    const kept = frame.slice()
    expect(rgbaOf(frame, layout, 2, 2).buffer).not.toBe(frame.buffer)
    expect(frame).toEqual(kept)
  })

  test.each([-1, 1])("is refused of a frame %i byte off what its layout takes", (off) => {
    const layout = frameLayout("yuva420p")
    // Luma, two planes of color of 2 by 2 and alpha: 9 + 2 * 4 + 9.
    expect(frameBytes(layout, 3, 3)).toBe(26)
    let thrown: unknown
    try {
      rgbaOf(new Uint8Array(frameBytes(layout, 3, 3) + off), layout, 3, 3)
    } catch (error) {
      thrown = error
    }
    expect(isToolError(thrown) && [thrown.code, thrown.message]).toEqual([
      "internal_error",
      "A frame is converted from exactly the bytes its layout takes.",
    ])
  })
})
