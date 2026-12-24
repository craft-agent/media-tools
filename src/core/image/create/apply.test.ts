import { afterEach, describe, expect, mock, spyOn, test } from "bun:test"
import { cropped, trimmed } from "../edit/crop"
import { CASES, expectedPicture, sourcePicture } from "../edit/edit.testing"
import { fitted } from "../edit/fit"
import * as flatten from "../edit/flatten"
import { shown } from "../edit/turn"
import { applied } from "./apply"
import { operationsOf } from "./operations"
import type { ImageCreateInput } from "./schemas"

afterEach(() => mock.restore())

/** The operations as a call lists them. */
type Given = NonNullable<ImageCreateInput["operations"]>

/** The orientation the tests turn by. */
const TURNED = { mirror: true, turn: 90 } as const

/** An operation that can be listed any number of times. */
const FLATTEN = { op: "flatten", color: "#000000" } as const

describe("operations applied to a picture", () => {
  test("give the pixels the same functions give one after another, and what each did", async () => {
    const source = await sourcePicture("cutout")
    const kept = Uint8Array.from(source.data)
    const operations = operationsOf([
      { op: "turn" },
      { op: "trim" },
      { op: "fit", mode: "contain", width: 16, height: 16, place: "middle", fill: "#102030", rule: "triangle" },
      { op: "crop", x: 1, y: 2, width: 10, height: 8 },
      { op: "flatten", color: "#FFFFFF" },
    ])
    const made = await applied(source, operations, TURNED)

    const trim = trimmed(shown(source, TURNED), 1)
    const fit = fitted(trim.pixels, {
      mode: "contain",
      canvas: { width: 16, height: 16 },
      place: "middle",
      fill: 0x102030,
      rule: "triangle",
    })
    const expected = flatten.flattened(cropped(fit.pixels, { x: 1, y: 2, width: 10, height: 8 }), 0xffffff)
    expect(made.pixels).toEqual(expected)
    expect(made.ran).toEqual([
      { op: "turn", mirror: true, turn: 90, width: 10, height: 13 },
      { op: "trim", alpha_at_least: 1, box: { x: 3, y: 3, width: 5, height: 7 }, width: 5, height: 7 },
      {
        op: "fit",
        mode: "contain",
        place: "middle",
        fill: "#102030",
        rule: "triangle",
        width: 16,
        height: 16,
        scaled: { width: 11, height: 16 },
        scale_x: 2.2,
        scale_y: 2.285714,
        x: 2,
        y: 0,
        filled: { left: 2, top: 0, right: 3, bottom: 0 },
        outside: { left: 0, top: 0, right: 0, bottom: 0 },
      },
      { op: "crop", x: 1, y: 2, width: 10, height: 8 },
      { op: "flatten", color: "#ffffff", width: 10, height: 8 },
    ])
    expect(source.data).toEqual(kept)
  })

  test("give a fit as the fixture keeps it, with the scale each axis took", async () => {
    const kept = CASES.fit.find(({ expected }) => expected === "fit-tones-contain-16x16-middle")!
    if (kept.mode !== "contain") throw new Error("The case is one of containing.")
    const { canvas, place: where, fill, rule, mapping } = kept
    const operations = operationsOf([{ op: "fit", mode: "contain", ...canvas, place: where, fill, rule }])
    const made = await applied(await sourcePicture(kept.source), operations, undefined)
    expect(made.pixels).toEqual(expectedPicture(kept))
    // The tones are 9 by 7 pixels, scaled to 16 by 12.
    expect(made.ran).toEqual([
      {
        op: "fit",
        mode: "contain",
        place: where,
        fill,
        rule,
        width: 16,
        height: 16,
        scaled: mapping.scaled,
        scale_x: 1.777778,
        scale_y: 1.714286,
        x: mapping.x,
        y: mapping.y,
        filled: mapping.filled,
        outside: mapping.cut,
      },
    ])
  })

  test.each([
    ["flood", 79],
    ["key", 90],
  ] as const)("give a removal by %s as the fixture keeps it, with what it counted", async (by, gone) => {
    const kept = CASES.remove.find(({ expected }) => expected === `remove-pocket-${by}-1`)!
    const operations = operationsOf([{ op: "remove", color: "#10C840", tolerance: 1, by }])
    const made = await applied(await sourcePicture("pocket"), operations, undefined)
    expect(made.pixels).toEqual(expectedPicture(kept))
    expect(made.ran).toStrictEqual([
      {
        op: "remove",
        color: "#10c840",
        tolerance: 1,
        by,
        matched: 90,
        reached: 79,
        unreached: 11,
        unreached_box: { x: 4, y: 3, width: 4, height: 3 },
        removed: gone,
        width: 12,
        height: 9,
      },
    ])
  })

  test("give two pictures for two orders of the same operations", async () => {
    const source = await sourcePicture("cutout")
    const run = async (given: Given) => (await applied(source, operationsOf(given), undefined)).pixels
    expect(await run([{ op: "trim" }, FLATTEN])).toMatchObject({ width: 7, height: 5 })
    expect(await run([FLATTEN, { op: "trim" }])).toMatchObject({ width: 13, height: 10 })
  })

  test("tell an operation the picture refuses where it stands", async () => {
    const source = await sourcePicture("cutout")
    const operations = operationsOf([{ op: "trim" }, FLATTEN, { op: "crop", x: 0, y: 0, width: 100, height: 1 }])
    await expect(applied(source, operations, undefined)).rejects.toMatchObject({
      code: "invalid_argument",
      message: "Operation 3 (crop): The box does not lie inside the picture, which is 7 by 5 pixels there.",
      details: { operation: 3, width: 7, height: 5 },
    })
  })

  test("call `before` with the place of each, and do nothing where there is none", async () => {
    const source = await sourcePicture("strip")
    const places: number[] = []
    const operations = operationsOf([{ op: "turn" }, { op: "trim" }])
    await applied(source, operations, undefined, (at) => {
      places.push(at)
    })
    expect(places).toEqual([1, 2])
    expect((await applied(source, [], undefined)).pixels).toBe(source)
  })

  test("wait for `before` before an operation runs", async () => {
    const source = await sourcePicture("strip")
    const order: string[] = []
    const real = flatten.flattened
    spyOn(flatten, "flattened").mockImplementation((pixels, color) => {
      order.push("flattened")
      return real(pixels, color)
    })
    await applied(source, operationsOf([FLATTEN, FLATTEN]), undefined, async (at) => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      order.push(`before ${at}`)
    })
    expect(order).toEqual(["before 1", "flattened", "before 2", "flattened"])
  })

  test("stop with what `before` rejects with, and run none of those left", async () => {
    const source = await sourcePicture("strip")
    const flattened = spyOn(flatten, "flattened")
    const stop = new Error("stop")
    const run = applied(source, operationsOf([FLATTEN, FLATTEN, FLATTEN]), undefined, async (at) => {
      if (at === 2) throw stop
    })
    await expect(run).rejects.toBe(stop)
    expect(flattened).toHaveBeenCalledTimes(1)
  })
})
