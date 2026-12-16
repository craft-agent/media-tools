import { describe, expect, test } from "bun:test"
import { orientationOf, parseMatrix, shownSize } from "./orientation"
import type { Orientation } from "./picture/types"

/** A display matrix as ffprobe prints it, from its first two rows' first two numbers in steps of a turn. */
function printed(a: number, b: number, c: number, d: number): string {
  const row = (number: number, values: readonly number[]) =>
    `0000000${number}:${values.map((value) => String(value).padStart(12)).join("")}\n`
  const one = 65_536
  return `\n${row(0, [a * one, b * one, 0])}${row(1, [c * one, d * one, 0])}${row(2, [0, 0, 1_073_741_824])}`
}

describe("a display matrix as ffprobe prints it", () => {
  test("is its nine numbers, row by row", () => {
    const turned = "\n00000000:            0       65536           0\n00000001:       -65536           0           0\n"
    expect(parseMatrix(`${turned}00000002:            0           0  1073741824\n`)).toEqual([
      0, 65_536, 0, -65_536, 0, 0, 0, 0, 1_073_741_824,
    ])
    expect(parseMatrix(printed(0, 1, -1, 0))).toEqual([0, 65_536, 0, -65_536, 0, 0, 0, 0, 1_073_741_824])
  })

  test("is none where the text is no such matrix", () => {
    const whole = printed(1, 0, 0, 1)
    const others = [
      "",
      "a title a person wrote",
      whole.replace("00000002:", "row three:"),
      whole.split("\n").slice(0, 3).join("\n"),
      `${whole}00000003:            0           0           0\n`,
      whole.replace("65536", "65536.5"),
      whole.replace("1073741824", "107374182400"),
    ]
    for (const other of [...others, undefined, 90, ["0 1 -1 0"]]) expect(parseMatrix(other)).toBeUndefined()
  })
})

describe("the orientation a display matrix gives", () => {
  test("is each of the eight turns and flips that keep a picture on its grid", () => {
    const matrices: Readonly<Record<string, readonly [boolean, Orientation["turn"]]>> = {
      "1 0 0 1": [false, 0],
      "0 1 -1 0": [false, 90],
      "-1 0 0 -1": [false, 180],
      "0 -1 1 0": [false, 270],
      "-1 0 0 1": [true, 0],
      "0 -1 -1 0": [true, 90],
      "1 0 0 -1": [true, 180],
      "0 1 1 0": [true, 270],
    }
    for (const [steps, [mirror, turn]] of Object.entries(matrices)) {
      const [a, b, c, d] = steps.split(" ").map(Number) as [number, number, number, number]
      expect([steps, orientationOf(parseMatrix(printed(a, b, c, d))!)]).toEqual([steps, { mirror, turn }])
    }
  })

  test("tells a picture mirrored left to right from one turned by 180 degrees", () => {
    expect(orientationOf([-65_536, 0, 0, 0, 65_536, 0, 0, 0, 1_073_741_824])).toEqual({ mirror: true, turn: 0 })
    expect(orientationOf([-65_536, 0, 0, 0, -65_536, 0, 0, 0, 1_073_741_824])).toEqual({ mirror: false, turn: 180 })
  })

  test("does not read where the matrix moves the picture", () => {
    expect(orientationOf([0, 65_536, 0, -65_536, 0, 0, 48 * 65_536, 0, 1_073_741_824])).toEqual({
      mirror: false,
      turn: 90,
    })
  })

  test("is none for a matrix with a perspective, though its turn looks like one of the eight", () => {
    for (const [u, v, w] of [
      [536_870_912, 0, 1_073_741_824],
      [0, -1, 1_073_741_824],
      [0, 0, 536_870_912],
      [0, 0, 0],
    ] as const) {
      expect(orientationOf([65_536, 0, u, 0, 65_536, v, 0, 0, w])).toBeUndefined()
    }
    expect(orientationOf([65_536, 0, 0, 0, 65_536, 0])).toBeUndefined()
  })

  test("is none for any other matrix", () => {
    const tilted = [56_755, -32_767, 0, 32_767, 56_755, 0, 0, 0, 1_073_741_824]
    const doubled = [131_072, 0, 0, 0, 131_072, 0, 0, 0, 1_073_741_824]
    const flat = [65_536, 65_536, 0, 0, 0, 0, 0, 0, 1_073_741_824]
    for (const matrix of [tilted, doubled, flat, [0, 0, 0, 0, 0, 0, 0, 0, 1_073_741_824], [65_536, 0, 0], []]) {
      expect(orientationOf(matrix)).toBeUndefined()
    }
  })
})

describe("the size a picture is shown at", () => {
  const upright = { mirror: false, turn: 0 } as const

  test("is the stored size where its samples are square and it is not turned", () => {
    expect(shownSize({ width: 64, height: 48 }, { num: 1, den: 1 }, upright)).toEqual({ width: 64, height: 48 })
    expect(shownSize({ width: 64, height: 48 }, { num: 1, den: 1 }, { mirror: true, turn: 180 })).toEqual({
      width: 64,
      height: 48,
    })
  })

  test("takes the sample aspect ratio into the width, rounded to the nearest pixel", () => {
    // 64 by 4 over 3 is 85 and a third.
    expect(shownSize({ width: 64, height: 48 }, { num: 4, den: 3 }, upright)).toEqual({ width: 85, height: 48 })
    expect(shownSize({ width: 720, height: 576 }, { num: 16, den: 15 }, upright)).toEqual({ width: 768, height: 576 })
    expect(shownSize({ width: 1440, height: 1080 }, { num: 4, den: 3 }, upright)).toEqual({
      width: 1920,
      height: 1080,
    })
  })

  test("rounds a half away from zero", () => {
    expect(shownSize({ width: 3, height: 2 }, { num: 1, den: 2 }, upright)).toEqual({ width: 2, height: 2 })
    expect(shownSize({ width: 5, height: 2 }, { num: 1, den: 2 }, upright)).toEqual({ width: 3, height: 2 })
    expect(shownSize({ width: 5, height: 2 }, { num: 49, den: 100 }, upright)).toEqual({ width: 2, height: 2 })
  })

  test("swaps the sides for a quarter turn, after the ratio", () => {
    expect(shownSize({ width: 64, height: 48 }, { num: 4, den: 3 }, { mirror: false, turn: 90 })).toEqual({
      width: 48,
      height: 85,
    })
    expect(shownSize({ width: 64, height: 48 }, { num: 1, den: 1 }, { mirror: true, turn: 270 })).toEqual({
      width: 48,
      height: 64,
    })
  })

  test("is none where the ratio leaves no pixel of width, or more than a number holds", () => {
    expect(shownSize({ width: 1, height: 48 }, { num: 1, den: 1000 }, upright)).toBeUndefined()
    const most = Number.MAX_SAFE_INTEGER
    expect(shownSize({ width: most, height: 48 }, { num: most, den: 1 }, upright)).toBeUndefined()
  })
})
