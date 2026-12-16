import { describe, expect, test } from "bun:test"
import { be, bytesOf, fixture } from "../file.testing"
import { sourceOfBytes } from "../source"
import { PNG_DATA, PNG_END, PNG_START, pngChunk, pngHeader, unfitOf } from "./picture.testing"
import { readPng } from "./png"

const read = (bytes: Uint8Array) => readPng(sourceOfBytes(bytes))
const png = (...parts: readonly (number | string | ArrayLike<number>)[]) => bytesOf(PNG_START, ...parts)

/** The control chunk of a frame, whose delay is `ticks` of the `perSecond` a second holds. */
const control = (ticks: number, perSecond: number) =>
  pngChunk("fcTL", be(0, 4), be(20, 4), be(12, 4), be(0, 8), be(ticks, 2), be(perSecond, 2), 0, 0)
const animation = (frames: number, plays: number) => pngChunk("acTL", be(frames, 4), be(plays, 4))
const FRAME_DATA = pngChunk("fdAT", be(0, 4), new Uint8Array(10))

const STILL = { width: 20, height: 12, bits: 8, interlaced: false, frames: 1 }

describe("what a PNG's header says", () => {
  test("is its size, its bits and how it stores a pixel, for a PNG of each color type", async () => {
    expect(await read(fixture("still.png"))).toEqual({ ...STILL, color: "rgba", transparency: "alpha_channel" })
    expect(await read(fixture("rgb.png"))).toEqual({ ...STILL, color: "rgb", transparency: "none" })
    expect(await read(fixture("palette.png"))).toEqual({ ...STILL, color: "palette", transparency: "none" })
    expect(await read(fixture("gray16.png"))).toEqual({ ...STILL, bits: 16, color: "gray", transparency: "none" })
    expect(await read(fixture("graya16.png"))).toEqual({
      ...STILL,
      bits: 16,
      color: "gray_alpha",
      transparency: "alpha_channel",
    })
  })

  test("is how it can hold transparency without a channel: by its palette, or by one color", async () => {
    expect(await read(fixture("palette-trns.png"))).toMatchObject({ color: "palette", transparency: "palette" })
    expect(await read(fixture("rgb-trns.png"))).toMatchObject({ color: "rgb", transparency: "color" })
    const gray = png(pngHeader(8, 0), pngChunk("tRNS", 0, 5), PNG_DATA, PNG_END)
    expect(await read(gray)).toMatchObject({ color: "gray", transparency: "color" })
  })

  test("takes no mark of transparency from a chunk of a length its color type does not have", async () => {
    const palette = pngChunk("PLTE", new Uint8Array(6))
    for (const chunks of [
      [pngHeader(8, 2), pngChunk("tRNS", 0)],
      [pngHeader(8, 0), pngChunk("tRNS", 0, 0, 0, 0, 0, 0)],
      [pngHeader(8, 3), palette, pngChunk("tRNS", 0, 0, 0)],
      [pngHeader(8, 3), palette, pngChunk("tRNS")],
      // The palette comes after the mark, which then marks none of its colors.
      [pngHeader(8, 3), pngChunk("tRNS", 0), palette],
    ]) {
      expect(await read(png(...chunks, PNG_DATA, PNG_END))).toMatchObject({ transparency: "none" })
    }
    expect(await read(png(pngHeader(8, 3), palette, pngChunk("tRNS", 0, 9), PNG_DATA))).toMatchObject({
      transparency: "palette",
    })
  })

  test("is whether its rows are stored in passes", async () => {
    expect(await read(fixture("interlaced.png"))).toMatchObject({ interlaced: true, color: "rgba" })
  })

  test("is read no further than the start of a still's data", async () => {
    const cut = png(pngHeader(8, 2), pngChunk("gAMA", be(45_455, 4)), be(5000, 4), "IDAT", 1, 2, 3)
    expect(await read(cut)).toEqual({ ...STILL, color: "rgb", transparency: "none" })
  })

  test("takes no mark of transparency from after the data, where a decoder takes none", async () => {
    const late = png(pngHeader(8, 3), PNG_DATA, pngChunk("tRNS", 0), PNG_END)
    expect(await read(late)).toMatchObject({ transparency: "none" })
  })
})

describe("what an animated PNG's chunks say", () => {
  test("is its frames, their delays and how often it plays", async () => {
    expect(await read(fixture("animated.png"))).toEqual({
      ...STILL,
      color: "rgba",
      transparency: "alpha_channel",
      frames: 3,
      animation: { loop_count: 2, seconds: 0.3, shortest_frame_seconds: 0.1, longest_frame_seconds: 0.1 },
    })
  })

  test("adds delays of other parts of a second as fractions, and takes hundredths where a frame names none", async () => {
    const bytes = png(
      pngHeader(8, 6),
      animation(3, 0),
      control(1, 3),
      PNG_DATA,
      control(1, 6),
      FRAME_DATA,
      control(25, 0),
      FRAME_DATA,
      PNG_END,
    )
    expect(await read(bytes)).toMatchObject({
      frames: 3,
      animation: { loop_count: 0, seconds: 0.75, shortest_frame_seconds: 0.166667, longest_frame_seconds: 0.333333 },
    })
  })

  test("counts the frames of an animation whose still picture is no frame of it", async () => {
    const bytes = png(
      pngHeader(8, 6),
      animation(2, 1),
      PNG_DATA,
      control(1, 2),
      FRAME_DATA,
      control(1, 2),
      FRAME_DATA,
      PNG_END,
    )
    expect(await read(bytes)).toMatchObject({ frames: 2, animation: { loop_count: 1, seconds: 1 } })
  })

  test("is no animation where the animation chunk follows the data, as a decoder has it", async () => {
    const bytes = png(pngHeader(8, 6), PNG_DATA, animation(2, 0), control(1, 2), FRAME_DATA, PNG_END)
    expect(await read(bytes)).toEqual({ ...STILL, color: "rgba", transparency: "alpha_channel" })
  })
})

describe("a PNG whose header does not fit its file", () => {
  test("says which chunk the file ends inside", async () => {
    const whole = png(pngHeader(8, 6), animation(2, 0), control(1, 10), PNG_DATA, control(1, 10), FRAME_DATA, PNG_END)
    expect(await unfitOf(read(PNG_START))).toBe("The file ends inside its header chunk.")
    expect(await unfitOf(read(whole.subarray(0, 30)))).toBe("The file ends inside its header chunk.")
    expect(await unfitOf(read(whole.subarray(0, 40)))).toBe("The file ends inside the chunks before its picture data.")
    expect(await unfitOf(read(whole.subarray(0, 48)))).toBe("The file ends inside its animation chunk.")
    expect(await unfitOf(read(whole.subarray(0, 70)))).toBe("The file ends inside the control chunk of frame 1.")
    expect(await unfitOf(read(whole.subarray(0, -30)))).toBe("The file ends inside a chunk of its picture data.")
    expect(await unfitOf(read(whole.subarray(0, -PNG_END.length)))).toBe("The file ends inside its picture data.")
  })

  test("says what its header chunk has wrong", async () => {
    const first = "Its first chunk is not the header chunk a PNG starts with."
    expect(await unfitOf(read(png(PNG_DATA, PNG_END)))).toBe(first)
    expect(await unfitOf(read(png(pngChunk("IHDR", be(20, 4), be(12, 4), 8, 6), PNG_DATA)))).toBe(
      "Its header chunk is not the 13 bytes long that one is.",
    )
    const side = "Its header gives a side of no pixels, or of more than a PNG can have."
    expect(await unfitOf(read(png(pngHeader(8, 6, { width: 0 }), PNG_DATA)))).toBe(side)
    expect(await unfitOf(read(png(pngHeader(8, 6, { height: 2 ** 31 }), PNG_DATA)))).toBe(side)
    const together = "Its header gives a color type and a bit depth that no PNG has together."
    for (const [bits, colorType] of [
      [4, 2],
      [16, 3],
      [8, 5],
      [3, 0],
      [8, 7],
    ] as const) {
      expect(await unfitOf(read(png(pngHeader(bits, colorType), PNG_DATA)))).toBe(together)
    }
    const method = "Its header names a compression, a filter or an interlacing that no PNG has."
    for (const rest of [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 2],
    ]) {
      expect(await unfitOf(read(png(pngHeader(8, 6, { rest }), PNG_DATA)))).toBe(method)
    }
  })

  test("says that it holds no picture data", async () => {
    expect(await unfitOf(read(png(pngHeader(8, 6), PNG_END)))).toBe("It holds no picture data.")
  })

  test("says that its animation counts other frames than it holds", async () => {
    const two = png(pngHeader(8, 6), animation(3, 0), control(1, 10), PNG_DATA, control(1, 10), FRAME_DATA, PNG_END)
    expect(await unfitOf(read(two))).toBe("Its animation chunk counts 3 frames, and the file holds 2.")
    const none = png(pngHeader(8, 6), animation(0, 0), PNG_DATA, PNG_END)
    expect(await unfitOf(read(none))).toBe("Its animation chunk counts 0 frames, and the file holds 0.")
  })

  test("says which frame has a control chunk and no data", async () => {
    const dataless = "Frame 2 has a control chunk and no data after it."
    const last = png(pngHeader(8, 6), animation(2, 0), control(1, 10), PNG_DATA, control(1, 10), PNG_END)
    expect(await unfitOf(read(last))).toBe(dataless)
    const twice = png(pngHeader(8, 6), animation(2, 0), control(1, 10), PNG_DATA, control(1, 10), control(1, 10))
    expect(await unfitOf(read(bytesOf(twice, FRAME_DATA, PNG_END)))).toBe(dataless)
    // The still picture is no frame of this animation, and its one frame has no data.
    const only = png(pngHeader(8, 6), animation(1, 0), PNG_DATA, control(1, 10), PNG_END)
    expect(await unfitOf(read(only))).toBe("Frame 1 has a control chunk and no data after it.")
  })

  test("says that the file ends inside the last chunk of an animation", async () => {
    const whole = png(pngHeader(8, 6), animation(1, 0), control(1, 10), PNG_DATA, PNG_END)
    expect(await read(whole)).toMatchObject({ frames: 1 })
    expect(await unfitOf(read(whole.subarray(0, -4)))).toBe("The file ends inside its last chunk.")
  })

  test("says that a chunk of its animation is not as long as one is", async () => {
    const short = png(pngHeader(8, 6), pngChunk("acTL", be(1, 4)), PNG_DATA, PNG_END)
    expect(await unfitOf(read(short))).toBe("Its animation chunk is not the 8 bytes long that one is.")
    const control25 = png(pngHeader(8, 6), animation(1, 0), pngChunk("fcTL", new Uint8Array(25)), PNG_DATA, PNG_END)
    expect(await unfitOf(read(control25))).toBe("Its frame control chunk is not the 26 bytes long that one is.")
  })
})
