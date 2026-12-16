import { describe, expect, test } from "bun:test"
import { bytesOf, fixture, le } from "../file.testing"
import { sourceOfBytes } from "../source"
import { readIco } from "./ico"
import { PNG_DATA, PNG_END, PNG_START, pngChunk, pngHeader, unfitOf } from "./picture.testing"

const read = (bytes: Uint8Array, limit = 50) => readIco(bytes, sourceOfBytes(bytes), limit)

/** An ICO of these images, each stored after the directory in the order given. */
function icoOf(...images: readonly Uint8Array[]): Uint8Array {
  let offset = 6 + 16 * images.length
  const entries = images.map((image) => {
    const entry = bytesOf(0, 0, 0, 0, le(1, 2), le(0, 2), le(image.length, 4), le(offset, 4))
    offset += image.length
    return entry
  })
  return bytesOf(le(0, 2), le(1, 2), le(images.length, 2), ...entries, ...images)
}

/** A bitmap as an ICO stores one: a header of `headerBytes` that gives twice the height, then its pixels. */
const bitmap = (width: number, height: number, bits: number, headerBytes = 40) =>
  bytesOf(
    le(headerBytes, 4),
    le(width, 4),
    le(height * 2, 4),
    le(1, 2),
    le(bits, 2),
    new Uint8Array(headerBytes - 16 + 8),
  )

const png = (bits: number, colorType: number, side: number, ...more: readonly Uint8Array[]) =>
  bytesOf(PNG_START, pngHeader(bits, colorType, { width: side, height: side }), ...more, PNG_DATA, PNG_END)

describe("what an ICO holds", () => {
  test("is each image's size, the bits of its pixel and how it is stored, from the image's own header", async () => {
    expect(await read(fixture("icons.ico"))).toEqual({
      count: 2,
      images: [
        { width: 16, height: 16, stored_as: "png", bits_per_pixel: 32, transparency: "alpha_channel" },
        { width: 32, height: 32, stored_as: "bitmap", bits_per_pixel: 32, transparency: "alpha_channel" },
      ],
    })
  })

  test("says a bitmap of fewer than 32 bits holds its transparency in a mask", async () => {
    const header = await read(icoOf(bitmap(16, 16, 24), bitmap(48, 48, 8), bitmap(32, 32, 32, 124)))
    expect(header.images).toEqual([
      { width: 16, height: 16, stored_as: "bitmap", bits_per_pixel: 24, transparency: "mask" },
      { width: 48, height: 48, stored_as: "bitmap", bits_per_pixel: 8, transparency: "mask" },
      { width: 32, height: 32, stored_as: "bitmap", bits_per_pixel: 32, transparency: "alpha_channel" },
    ])
  })

  test("reads an image stored as a PNG as a PNG is read", async () => {
    const marked = [pngChunk("PLTE", new Uint8Array(6)), pngChunk("tRNS", 0)]
    const header = await read(icoOf(png(8, 6, 256), png(8, 3, 64, ...marked), png(8, 2, 24), png(16, 4, 16)))
    expect(header.images).toEqual([
      { width: 256, height: 256, stored_as: "png", bits_per_pixel: 32, transparency: "alpha_channel" },
      { width: 64, height: 64, stored_as: "png", bits_per_pixel: 8, transparency: "palette" },
      { width: 24, height: 24, stored_as: "png", bits_per_pixel: 24, transparency: "none" },
      { width: 16, height: 16, stored_as: "png", bits_per_pixel: 32, transparency: "alpha_channel" },
    ])
  })

  test("says a bitmap of 32 bits holds no channel where its masks give none to transparency", async () => {
    /** A header of 56 bytes whose pixels are told by masks, the last of them the mask of the transparency. */
    const masked = (alpha: number) =>
      bytesOf(le(56, 4), le(16, 4), le(32, 4), le(1, 2), le(32, 2), le(3, 4), new Uint8Array(32), le(alpha, 4))
    const header = await read(icoOf(masked(0), masked(0xff00_0000)))
    expect(header.images.map(({ transparency }) => transparency)).toEqual(["mask", "alpha_channel"])
    // Masks after a header of 40 bytes are three, and none is for transparency.
    const three = bytesOf(le(40, 4), le(16, 4), le(32, 4), le(1, 2), le(32, 2), le(3, 4), new Uint8Array(32))
    expect((await read(icoOf(three))).images[0]?.transparency).toBe("mask")
  })

  test("reads the headers of as many images as were asked for, and counts them all", async () => {
    const many = icoOf(...Array.from({ length: 5 }, (_, index) => bitmap(16 + index, 16 + index, 32)))
    const header = await read(many, 2)
    expect(header.count).toBe(5)
    expect(header.images.map(({ width }) => width)).toEqual([16, 17])
    // An image past those that are read is not looked at.
    const last = icoOf(bitmap(16, 16, 32), bytesOf("no image at all, of 24b."))
    expect((await read(last, 1)).images).toHaveLength(1)
  })
})

describe("an ICO whose images do not fit their headers", () => {
  test("says which image is neither a PNG nor a bitmap", async () => {
    expect(await unfitOf(read(icoOf(bitmap(16, 16, 32), bytesOf("no image at all, of 24b."))))).toBe(
      "Image 2 is neither a PNG nor a bitmap.",
    )
    expect(await unfitOf(read(icoOf(bytesOf(le(40, 4), le(16, 4)))))).toBe("Image 1 is neither a PNG nor a bitmap.")
    expect(await unfitOf(read(icoOf(bitmap(16, 16, 32, 41))))).toBe("Image 1 is neither a PNG nor a bitmap.")
  })

  test("says which image ends inside the header of its bitmap", async () => {
    const start = bitmap(16, 16, 32, 124).subarray(0, 20)
    expect(await unfitOf(read(icoOf(bitmap(16, 16, 32), start)))).toBe("Image 2 ends inside the header of its bitmap.")
  })

  test("says which bitmap gives a size no image of an ICO has", async () => {
    const size = "The bitmap of image 1 gives a size no image of an ICO has."
    expect(await unfitOf(read(icoOf(bitmap(0, 16, 32))))).toBe(size)
    expect(await unfitOf(read(icoOf(bitmap(16, 0, 32))))).toBe(size)
    const odd = bytesOf(le(40, 4), le(16, 4), le(33, 4), le(1, 2), le(32, 2), new Uint8Array(32))
    expect(await unfitOf(read(icoOf(odd)))).toBe(size)
  })

  test("says what a PNG it stores has wrong, as for a PNG", async () => {
    const broken = bytesOf(PNG_START, pngHeader(8, 5), PNG_DATA, PNG_END)
    expect(await unfitOf(read(icoOf(bitmap(16, 16, 32), broken)))).toBe(
      "Its header gives a color type and a bit depth that no PNG has together.",
    )
    // The PNG ends where its image does, though the file goes on.
    const cut = icoOf(png(8, 6, 16).subarray(0, 20), bitmap(16, 16, 32))
    expect(await unfitOf(read(cut))).toBe("The file ends inside its header chunk.")
  })
})
