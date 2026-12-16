import { describe, expect, test } from "bun:test"
import { bytesOf, fixture } from "./file.testing"
import { isPicture, type PictureKind } from "./kinds"
import { readPicture } from "./picture"
import { PNG_END, PNG_START, pngHeader } from "./picture/picture.testing"
import { sourceOfBytes } from "./source"
import { HEAD_BYTES, tellKind } from "./tell"

/** Tells what the bytes are and reads the picture they are, as a tool does. */
async function read(bytes: Uint8Array, signal?: AbortSignal) {
  const source = sourceOfBytes(bytes)
  const kind = await tellKind(source)
  if (!isPicture(kind)) throw new Error(`The bytes are no picture: ${kind}`)
  return { kind, header: await readPicture(kind, bytes.subarray(0, HEAD_BYTES), source, { limit: 50, signal }) }
}

const refusal = (bytes: Uint8Array) => read(bytes).catch((error: unknown) => error)

/** A picture of each kind, with what its header says of its size and its frames. */
const PICTURES: Readonly<Record<string, [PictureKind, object]>> = {
  "still.png": ["png", { width: 20, height: 12, frames: 1, transparency: "alpha_channel" }],
  "animated.png": ["png", { width: 20, height: 12, frames: 3 }],
  "still.jpg": ["jpeg", { width: 20, height: 12, frames: 1, shown: { width: 20, height: 12 } }],
  "still.gif": ["gif", { width: 20, height: 12, frames: 1 }],
  "animated.gif": ["gif", { width: 20, height: 12, frames: 5 }],
  "still.webp": ["webp", { width: 20, height: 12, frames: 1 }],
  "animated.webp": ["webp", { width: 20, height: 12, frames: 5 }],
  "icons.ico": ["ico", { count: 2 }],
  "mark.svg": ["svg", { width: "20mm", height: "12mm", view_box: "0 0 20 12" }],
}

describe("what a picture's header says", () => {
  test("is read by the package for a picture of each kind, with no program", async () => {
    for (const [name, [kind, facts]] of Object.entries(PICTURES)) {
      const picture = await read(fixture(name))
      expect([name, picture.kind]).toEqual([name, kind])
      expect(picture.header).toMatchObject(facts)
    }
  })

  test("is the size and the frames of an animated WebP", async () => {
    const { header } = await read(fixture("animated.webp"))
    expect(header).toMatchObject({ width: 20, height: 12, frames: 5, animation: { seconds: 1 } })
  })

  test("is the headers of as many images of an ICO as were asked for", async () => {
    const bytes = fixture("icons.ico")
    const source = sourceOfBytes(bytes)
    const header = await readPicture("ico", bytes, source, { limit: 1 })
    expect(header.count).toBe(2)
    expect(header.images).toHaveLength(1)
  })
})

describe("a picture whose header does not fit its file", () => {
  test("is refused as an argument, in a sentence that names its kind and what is wrong", async () => {
    const starts = (name: string) =>
      `The file starts as ${name} does and does not go on as one, so nothing of it is read.`
    expect(await refusal(bytesOf(PNG_START))).toMatchObject({
      code: "invalid_argument",
      message: `${starts("PNG")} The file ends inside its header chunk.`,
    })
    expect(await refusal(bytesOf(PNG_START, pngHeader(8, 6), PNG_END))).toMatchObject({
      code: "invalid_argument",
      message: `${starts("PNG")} It holds no picture data.`,
    })
    expect(await refusal(fixture("still.jpg").subarray(0, 100))).toMatchObject({
      code: "invalid_argument",
      message: `${starts("JPEG")} The file ends inside the segments before its frame header.`,
    })
    expect(await refusal(fixture("animated.gif").subarray(0, -5))).toMatchObject({
      code: "invalid_argument",
      message: `${starts("GIF")} The file ends inside image 5.`,
    })
    expect(await refusal(fixture("animated.webp").subarray(0, -40))).toMatchObject({
      code: "invalid_argument",
      message: `${starts("WebP")} The file ends inside frame 5.`,
    })
    expect(await refusal(bytesOf('<svg width="20"'))).toMatchObject({
      code: "invalid_argument",
      message: `${starts("SVG")} The start tag of its root element does not end as a start tag does.`,
    })
  })

  test("is refused the same way when an image of an ICO does not fit", async () => {
    const bytes = fixture("icons.ico").slice()
    // The first image is stored as a PNG: its header chunk is given another name.
    bytes.set(bytesOf("IHDX"), 38 + 12)
    expect(await refusal(bytes)).toMatchObject({
      code: "invalid_argument",
      message:
        "The file starts as ICO does and does not go on as one, so nothing of it is read. Its first chunk is not the header chunk a PNG starts with.",
    })
  })
})

describe("the reading of a picture", () => {
  test("stops once the call was cancelled, without a word on the picture, whatever its kind", async () => {
    const controller = new AbortController()
    controller.abort()
    for (const name of Object.keys(PICTURES)) {
      const error = await read(fixture(name), controller.signal).catch((thrown: unknown) => thrown)
      expect([name, error]).toEqual([name, expect.objectContaining({ name: "AbortError" })])
    }
  })
})
