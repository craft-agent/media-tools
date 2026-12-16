import { latin1, viewOf } from "../bytes"
import type { ByteSource } from "../source"
import { delays } from "./animation"
import { cursorOf, type Cursor } from "./cursor"
import { unfit, within } from "./error"
import type { Animation, Transparency } from "./types"

/** What a GIF's screen descriptor says, and what a walk over its blocks counts. */
export type GifHeader = {
  /** The sides of the screen every image of the file is placed on. */
  width: number
  height: number
  /** The images the file holds. A GIF's header counts none, so every block is walked to count them. */
  frames: number
  /** `color` where an image names a color that stands for no color. */
  transparency: Transparency
  /** Of a GIF of more than one image. */
  animation?: Animation
}

/** The bytes a GIF starts with: its signature, then the descriptor of its screen. */
const START_BYTES = 13

/** The bytes of an image's descriptor after the byte that introduces it. */
const IMAGE_BYTES = 9

/** The bit of a packed byte that says a color table follows, and the bits that give the table's size. */
const TABLE_FLAG = 0x80
const TABLE_SIZE_BITS = 0b111

/** The bytes that introduce an image and an extension, and the byte a GIF ends with. */
const IMAGE = 0x2c
const EXTENSION = 0x21
const TRAILER = 0x3b

/**
 * The extensions that are read: the control of what is drawn after it, a text drawn over the picture, and an
 * application's own.
 */
const GRAPHIC_CONTROL = 0xf9
const PLAIN_TEXT = 0x01
const APPLICATION = 0xff

/** The bytes of a graphic control that are read, and the bit of its first that says a color stands for no color. */
const CONTROL_BYTES = 4
const TRANSPARENT_FLAG = 0x01

/** The applications whose extension counts the loops of an animation, and the sub-block that holds the count. */
const LOOPING: ReadonlySet<string> = new Set(["NETSCAPE2.0", "ANIMEXTS1.0"])
const LOOP_BLOCK_BYTES = 3
const LOOP_BLOCK_ID = 1

/** The parts of a second a delay counts in: hundredths. */
const DELAY_PARTS = 100

/** The bytes one color of a color table takes. */
const COLOR_BYTES = 3

/** The bytes of the color table a packed byte announces, or 0 when it announces none: three for each color. */
function tableBytes(packed: number): number {
  return packed & TABLE_FLAG ? COLOR_BYTES * (1 << ((packed & TABLE_SIZE_BITS) + 1)) : 0
}

/** Passes the sub-blocks of a block: each its length in one byte and then its bytes, up to one of length 0. */
async function skipBlocks(cursor: Cursor): Promise<void> {
  for (;;) {
    const [length] = await cursor.take(1)
    if (length === 0) return
    cursor.skip(length!)
  }
}

/** What a graphic control says of what is drawn after it, until that takes it; no delay where there was no control. */
type Pending = { delay: number | undefined; transparent: boolean }

/**
 * Reads an extension, the cursor standing after the byte that introduces it. A graphic control gives the delay and
 * the transparency of what is drawn after it, an image or a text, and a text takes the control as an image
 * would. A looping application's extension gives the count of loops.
 */
async function readExtension(cursor: Cursor, pending: Pending): Promise<number | undefined> {
  const [label, length] = await cursor.take(2)
  const data = await cursor.take(length!)
  let loops: number | undefined
  if (label === GRAPHIC_CONTROL && data.length === CONTROL_BYTES) {
    pending.transparent = (data[0]! & TRANSPARENT_FLAG) !== 0
    pending.delay = viewOf(data).getUint16(1, true)
  } else if (label === PLAIN_TEXT) {
    pending.transparent = false
    pending.delay = undefined
  } else if (label === APPLICATION && LOOPING.has(latin1(data, 0, data.length))) {
    const [blockLength] = await cursor.take(1)
    if (blockLength === 0) return undefined
    const block = await cursor.take(blockLength!)
    if (block.length >= LOOP_BLOCK_BYTES && block[0] === LOOP_BLOCK_ID) loops = viewOf(block).getUint16(1, true)
  }
  // The extension's own length was 0 where it holds no data: then the byte that was read was its end.
  if (length !== 0) await skipBlocks(cursor)
  return loops
}

/**
 * Reads what a GIF holds without decoding a pixel: the size of its screen from its header, and by a walk over
 * every block the images, their delays, the count of loops and whether an image names a transparent color. An
 * image with no control before it gives no delay. A file that ends between two blocks, with no trailer, is read
 * as far as it goes.
 */
export async function readGif(source: ByteSource, signal?: AbortSignal): Promise<GifHeader> {
  const cursor = cursorOf(source, 0, signal)
  const start = await within("its header", async () => {
    const bytes = await cursor.take(START_BYTES)
    cursor.skip(tableBytes(bytes[10]!))
    return viewOf(bytes)
  })
  const screen = { width: start.getUint16(6, true), height: start.getUint16(8, true) }
  // No image lies on a screen of no pixels, and a decoder refuses one.
  if (screen.width === 0 || screen.height === 0) throw unfit("Its screen has a side of no pixels.")
  const images = delays()
  const pending: Pending = { delay: undefined, transparent: false }
  let transparent = false
  let loops: number | undefined
  while (cursor.left > 0) {
    const [introducer] = await cursor.take(1)
    if (introducer === TRAILER) break
    if (introducer === EXTENSION) {
      loops = (await within("an extension", () => readExtension(cursor, pending))) ?? loops
      continue
    }
    if (introducer !== IMAGE) {
      const before = images.frames === 0 ? "its header" : `image ${images.frames}`
      throw unfit(`What follows ${before} is no block of a GIF.`)
    }
    await within(`image ${images.frames + 1}`, async () => {
      const descriptor = await cursor.take(IMAGE_BYTES)
      // The table of the image's own colors, then the byte that sizes its codes, then its data.
      cursor.skip(tableBytes(descriptor[8]!) + 1)
      await skipBlocks(cursor)
    })
    images.count(pending.delay, DELAY_PARTS)
    transparent ||= pending.transparent
    pending.delay = undefined
    pending.transparent = false
  }
  if (images.frames === 0) throw unfit("It holds no image.")
  return {
    ...screen,
    frames: images.frames,
    transparency: transparent ? "color" : "none",
    ...(images.frames > 1 ? { animation: images.animation(loops) } : {}),
  }
}
