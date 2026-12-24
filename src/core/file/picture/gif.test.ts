import { describe, expect, test } from "bun:test"
import { bytesOf, fixture, le } from "../file.testing"
import { sourceOfBytes } from "../source"
import { readGif } from "./gif"
import { unfitOf } from "./picture.testing"

const read = (bytes: Uint8Array) => readGif(sourceOfBytes(bytes))

/** A table of two colors, which a packed byte announces by its top bit. */
const TABLE = new Uint8Array(6)
const WITH_TABLE = 0x80

/** The header and the screen of a GIF of 20 by 12, with a table of the screen's colors when asked. */
const screen = (table = false, version = "GIF89a") =>
  bytesOf(version, le(20, 2), le(12, 2), table ? WITH_TABLE : 0, 0, 0, table ? TABLE : [])

/** Where an image lies on the screen, and its two sides. */
type Placed = readonly [x: number, y: number, width: number, height: number]

/** The whole of the screen of 20 by 12, which an image covers unless a test says. */
const WHOLE: Placed = [0, 0, 20, 12]

/** An image: its descriptor, a table of its own when asked, the size of its codes, and its data in two blocks. */
const image = (table = false, placed: Placed = WHOLE) =>
  bytesOf(
    0x2c,
    placed.flatMap((side) => le(side, 2)),
    table ? WITH_TABLE : 0,
    table ? TABLE : [],
    [2, 3, 1, 2, 3, 2, 4, 5, 0],
  )

/** The control of the image after it: its delay in hundredths of a second, and whether a color stands for none. */
const control = (delay: number, transparent = false) => bytesOf(0x21, 0xf9, 4, transparent ? 1 : 0, le(delay, 2), 0, 0)

/** The extension by which an application counts the loops of an animation. */
const loops = (count: number, application = "NETSCAPE2.0") =>
  bytesOf(0x21, 0xff, 11, application, 3, 1, le(count, 2), 0)

const comment = (text: string) => bytesOf(0x21, 0xfe, text.length, text, 0)
const TRAILER = 0x3b

describe("what a GIF holds", () => {
  test("is the size of its screen and one image, for a still", async () => {
    expect(await read(fixture("still.gif"))).toEqual({ width: 20, height: 12, frames: 1, transparency: "none" })
    expect(await read(bytesOf(screen(true, "GIF87a"), image(), TRAILER))).toEqual({
      width: 20,
      height: 12,
      frames: 1,
      transparency: "none",
    })
  })

  test("is its images, their delays and its loops, counted by a walk over its blocks", async () => {
    expect(await read(fixture("animated.gif"))).toEqual({
      width: 20,
      height: 12,
      frames: 5,
      transparency: "color",
      animation: { loop_count: 0, seconds: 1, shortest_frame_seconds: 0.2, longest_frame_seconds: 0.2 },
    })
    expect(await read(fixture("clear.gif"))).toMatchObject({ frames: 2, transparency: "color" })
  })

  test("takes each image's delay from the control before it", async () => {
    const bytes = bytesOf(screen(), control(7), image(), control(0), image(true), control(50), image(), TRAILER)
    expect(await read(bytes)).toEqual({
      width: 20,
      height: 12,
      frames: 3,
      transparency: "none",
      animation: { seconds: 0.57, shortest_frame_seconds: 0, longest_frame_seconds: 0.5 },
    })
  })

  test("gives no time where an image has no control, rather than a delay of nothing", async () => {
    const why = "The file gives no delay for 1 of its 3 frames."
    const header = await read(bytesOf(screen(), loops(2), control(7), image(), image(), control(50), image(), TRAILER))
    expect(header.animation).toEqual({
      loop_count: 2,
      absent: { seconds: why, shortest_frame_seconds: why, longest_frame_seconds: why },
    })
  })

  test("lets a text drawn over the picture take the control before it, as an image would", async () => {
    const text = bytesOf(0x21, 0x01, 12, new Uint8Array(12), 3, "abc", 0)
    const header = await read(bytesOf(screen(), control(100, true), text, image(), control(10), image(), TRAILER))
    expect(header.transparency).toBe("none")
    // A text is no image: the first image is the one after it.
    const after = await read(bytesOf(screen(), text, image(false, [3, 2, 10, 6]), TRAILER))
    expect(after.first_image).toEqual({ x: 3, y: 2, width: 10, height: 6 })
    expect(header.animation?.absent?.seconds).toBe("The file gives no delay for 1 of its 2 frames.")
    // A comment between a control and its image takes nothing.
    const kept = await read(bytesOf(screen(), control(100), comment("a note"), image(), control(10), image(), TRAILER))
    expect(kept.animation).toMatchObject({ seconds: 1.1 })
  })

  test("reads no control that is not the four bytes one is", async () => {
    const long = bytesOf(0x21, 0xf9, 5, 1, le(100, 2), 0, 0, 0)
    const header = await read(bytesOf(screen(), long, image(), control(10), image(), TRAILER))
    expect(header).toMatchObject({ transparency: "none", animation: { absent: {} } })
  })

  test("says a color stands for none where one image's control says so", async () => {
    const bytes = bytesOf(screen(), control(10), image(), control(10, true), image(), TRAILER)
    expect(await read(bytes)).toMatchObject({ transparency: "color" })
    // A control that no image follows describes nothing.
    expect(await read(bytesOf(screen(), image(), control(10, true), TRAILER))).toMatchObject({ transparency: "none" })
  })

  test("takes the count of loops from either application that gives one, and none from another", async () => {
    const frames = [control(10), image(), control(10), image(), TRAILER]
    expect(await read(bytesOf(screen(), loops(3), ...frames))).toMatchObject({ animation: { loop_count: 3 } })
    expect(await read(bytesOf(screen(), loops(0, "ANIMEXTS1.0"), ...frames))).toMatchObject({
      animation: { loop_count: 0 },
    })
    const other = await read(bytesOf(screen(), loops(3, "XMP DataXMP"), ...frames))
    expect(other.animation).toEqual({ seconds: 0.2, shortest_frame_seconds: 0.1, longest_frame_seconds: 0.1 })
  })

  test("passes the extensions it does not read, with their blocks or with none", async () => {
    const empty = bytesOf(0x21, 0xfe, 0)
    const bytes = bytesOf(
      screen(),
      comment("a note"),
      empty,
      bytesOf(0x21, 0xff, 11, "NETSCAPE2.0", 0),
      image(),
      TRAILER,
    )
    expect(await read(bytes)).toMatchObject({ frames: 1 })
  })

  test("is where its first image lies, where that is not the whole of the screen", async () => {
    const placed = async (first: Placed, ...more: Uint8Array[]) =>
      (await read(bytesOf(screen(), image(false, first), ...more, TRAILER))).first_image
    expect(await placed([3, 2, 10, 6])).toEqual({ x: 3, y: 2, width: 10, height: 6 })
    expect(await placed([0, 0, 20, 11])).toEqual({ x: 0, y: 0, width: 20, height: 11 })
    expect(await placed([1, 0, 20, 12])).toEqual({ x: 1, y: 0, width: 20, height: 12 })
    expect(await placed([0, 1, 20, 12])).toEqual({ x: 0, y: 1, width: 20, height: 12 })
    expect(await placed([0, 0, 19, 12])).toEqual({ x: 0, y: 0, width: 19, height: 12 })
    // An image that covers the screen is said nothing of, and no later image counts.
    expect(await placed(WHOLE)).toBeUndefined()
    expect(await placed(WHOLE, image(false, [3, 2, 10, 6]))).toBeUndefined()
    expect(await placed([3, 2, 10, 6], image())).toEqual({ x: 3, y: 2, width: 10, height: 6 })
  })

  test("gives a first image as its descriptor says, past the screen and of no size too", async () => {
    const said = async (first: Placed) => (await read(bytesOf(screen(), image(true, first), TRAILER))).first_image
    expect(await said([15, 2, 10, 6])).toEqual({ x: 15, y: 2, width: 10, height: 6 })
    expect(await said([0, 0, 300, 12])).toEqual({ x: 0, y: 0, width: 300, height: 12 })
    expect(await said([65_535, 65_535, 65_535, 65_535])).toEqual({
      x: 65_535,
      y: 65_535,
      width: 65_535,
      height: 65_535,
    })
    expect(await said([0, 0, 0, 0])).toEqual({ x: 0, y: 0, width: 0, height: 0 })
  })

  test("is read as far as it goes when it ends between two blocks, with no trailer", async () => {
    expect(await read(bytesOf(screen(), image(), image()))).toMatchObject({ frames: 2 })
  })

  test("is not read past its trailer", async () => {
    expect(await read(bytesOf(screen(), image(), TRAILER, image(), 0x99))).toMatchObject({ frames: 1 })
  })
})

describe("a GIF whose blocks do not fit its file", () => {
  test("says what the file ends inside", async () => {
    expect(await unfitOf(read(bytesOf("GIF89a", le(20, 2))))).toBe("The file ends inside its header.")
    expect(await unfitOf(read(screen(true).subarray(0, -1)))).toBe("The file ends inside its header.")
    const two = bytesOf(screen(), image(), image())
    expect(await unfitOf(read(two.subarray(0, -1)))).toBe("The file ends inside image 2.")
    expect(await unfitOf(read(two.subarray(0, -15)))).toBe("The file ends inside image 2.")
    expect(await unfitOf(read(bytesOf(screen(), image(), control(10).subarray(0, 5))))).toBe(
      "The file ends inside an extension.",
    )
    expect(await unfitOf(read(bytesOf(screen(), 0x21)))).toBe("The file ends inside an extension.")
  })

  test("says that its screen has a side of no pixels, on which no image lies", async () => {
    const sized = (width: number, height: number) => bytesOf("GIF89a", le(width, 2), le(height, 2), 0, 0, 0)
    for (const [width, height] of [
      [0, 12],
      [20, 0],
      [0, 0],
    ] as const) {
      expect(await unfitOf(read(bytesOf(sized(width, height), image(), TRAILER)))).toBe(
        "Its screen has a side of no pixels.",
      )
    }
    expect(await read(bytesOf(sized(1, 1), image(), TRAILER))).toMatchObject({ width: 1, height: 1 })
  })

  test("says that it holds no image, or what is no block", async () => {
    expect(await unfitOf(read(bytesOf(screen(), TRAILER)))).toBe("It holds no image.")
    expect(await unfitOf(read(screen()))).toBe("It holds no image.")
    expect(await unfitOf(read(bytesOf(screen(), 0x00, image())))).toBe("What follows its header is no block of a GIF.")
    expect(await unfitOf(read(bytesOf(screen(), image(), 0x7f)))).toBe("What follows image 1 is no block of a GIF.")
  })
})
