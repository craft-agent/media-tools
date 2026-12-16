import { ascii, holds, viewOf } from "../bytes"
import type { ByteSource } from "../source"
import { cursorOf } from "./cursor"
import { unfit, within } from "./error"
import { turned, type Orientation, type Size, type Transparency } from "./types"

/** How a JPEG's picture is coded, by the marker of its frame header; `other` for the kinds that are hardly written. */
export const JPEG_PROCESSES = ["baseline", "extended", "progressive", "lossless", "other"] as const

export type JpegProcess = (typeof JPEG_PROCESSES)[number]

/** What the frame header of a JPEG says, and the orientation its Exif data gives. */
export type JpegHeader = Size & {
  /** The bits of one sample. */
  bits: number
  /** How many components a pixel has: one for gray, three for color, four with a key. */
  components: number
  process: JpegProcess
  /** For each component, the samples it has across and down in one unit of the picture: `2x2` beside `1x1`. */
  sampling: string[]
  /** How the stored picture is brought to the way it is shown; no turn and no mirror where the file gives none. */
  orientation: Orientation
  /** The size of the picture once it is brought to its orientation. */
  shown: Size
  transparency: Transparency
  frames: number
}

/** The bytes before the first segment: the marker that starts an image. */
const START_BYTES = 2

/** The bytes of a segment's length, which counts itself. */
const LENGTH_BYTES = 2

/** The byte every marker starts with, and may be filled with before its code. */
const MARK = 0xff

/** The codes of the markers that are read, and of those that stand alone, with no length after them. */
const END_OF_IMAGE = 0xd9
const START_OF_SCAN = 0xda
const APPLICATION_1 = 0xe1
const ALONE: ReadonlySet<number> = new Set([0x01, 0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8])

/** The codes of the frame headers from the first to the last, and those in between that are no frame header. */
const FIRST_FRAME = 0xc0
const LAST_FRAME = 0xcf
const NO_FRAME: ReadonlySet<number> = new Set([0xc4, 0xc8, 0xcc])

/** How a picture is coded, by the code of its frame header. */
const PROCESSES: Readonly<Record<number, JpegProcess>> = {
  0xc0: "baseline",
  0xc1: "extended",
  0xc2: "progressive",
  0xc3: "lossless",
}

/** The bytes of a frame header before its components, and the bytes of one component. */
const FRAME_BYTES = 6
const COMPONENT_BYTES = 3

/** How Exif data starts in its segment, and the tag of the orientation in it. */
const EXIF_START = [...ascii("Exif"), 0, 0]
const ORIENTATION_TAG = 0x0112

/** The byte orders a block of Exif data names, the number that follows either, and the type of a 16-bit value. */
const LITTLE_ENDIAN = ascii("II")
const BIG_ENDIAN = ascii("MM")
const TIFF_NUMBER = 42
const SHORT = 3

/** The bytes a block of Exif data starts with, and the bytes of one entry of its directory. */
const TIFF_START_BYTES = 8
const ENTRY_BYTES = 12

/** The eight orientations Exif numbers from 1, each as the mirror and the turn that bring a picture to it. */
const ORIENTATIONS: Readonly<Record<number, Orientation>> = {
  1: { mirror: false, turn: 0 },
  2: { mirror: true, turn: 0 },
  3: { mirror: false, turn: 180 },
  4: { mirror: true, turn: 180 },
  5: { mirror: true, turn: 270 },
  6: { mirror: false, turn: 90 },
  7: { mirror: true, turn: 90 },
  8: { mirror: false, turn: 270 },
}

/**
 * The orientation a segment of Exif data gives, as Exif numbers it, or undefined when the segment holds no Exif
 * data or the data gives none. Data that does not hold together gives none: it is beside the picture, not of it.
 */
function exifOrientation(segment: Uint8Array): number | undefined {
  if (!holds(segment, EXIF_START)) return undefined
  const block = segment.subarray(EXIF_START.length)
  const little = holds(block, LITTLE_ENDIAN)
  if (block.length < TIFF_START_BYTES || (!little && !holds(block, BIG_ENDIAN))) return undefined
  const view = viewOf(block)
  const directory = view.getUint32(4, little)
  if (view.getUint16(2, little) !== TIFF_NUMBER || directory + 2 > block.length) return undefined
  const entries = view.getUint16(directory, little)
  for (let index = 0; index < entries; index++) {
    const entry = directory + 2 + index * ENTRY_BYTES
    if (entry + ENTRY_BYTES > block.length) return undefined
    if (view.getUint16(entry, little) !== ORIENTATION_TAG) continue
    const one = view.getUint16(entry + 2, little) === SHORT && view.getUint32(entry + 4, little) === 1
    return one ? view.getUint16(entry + 8, little) : undefined
  }
  return undefined
}

/** What a frame header says, from the bytes of its segment. */
function frameOf(code: number, segment: Uint8Array): Omit<JpegHeader, "orientation" | "shown"> {
  const components = segment[5] ?? 0
  if (segment.length < FRAME_BYTES + components * COMPONENT_BYTES || components === 0) {
    throw unfit("Its frame header is shorter than the components it counts, or counts none.")
  }
  const view = viewOf(segment)
  const size = { width: view.getUint16(3), height: view.getUint16(1) }
  if (size.width === 0) throw unfit("Its frame header gives a width of no pixels.")
  // A height of 0 stands for one that a marker after the picture data gives, which hardly a writer uses.
  if (size.height === 0) throw unfit("Its frame header leaves its height to a marker after the picture data.")
  const sampling = Array.from({ length: components }, (_, index) => {
    const factors = segment[FRAME_BYTES + index * COMPONENT_BYTES + 1]!
    return `${factors >> 4}x${factors & 0x0f}`
  })
  const bits = view.getUint8(0)
  if (bits === 0) throw unfit("Its frame header gives samples of no bits.")
  return {
    ...size,
    bits,
    components,
    process: PROCESSES[code] ?? "other",
    sampling,
    transparency: "none",
    frames: 1,
  }
}

/**
 * Reads what a JPEG's frame header says: its size, the bits and the components of a pixel, and how it is coded,
 * from the segments before its picture data. Where a segment of Exif data gives an orientation, the size as shown
 * follows it. Nothing is decoded.
 */
export async function readJpeg(source: ByteSource, signal?: AbortSignal): Promise<JpegHeader> {
  const cursor = cursorOf(source, START_BYTES, signal)
  let orientation: Orientation | undefined
  let described = false
  return within("the segments before its frame header", async () => {
    for (;;) {
      let [code] = await cursor.take(1)
      if (code !== MARK) throw unfit("What stands before its frame header is no segment of a JPEG.")
      while (code === MARK) [code] = await cursor.take(1)
      if (code === END_OF_IMAGE) throw unfit("It ends before its frame header.")
      if (code === START_OF_SCAN) throw unfit("Its picture data starts before a frame header.")
      if (ALONE.has(code!)) continue
      const length = viewOf(await cursor.take(LENGTH_BYTES)).getUint16(0)
      if (length < LENGTH_BYTES) throw unfit("A segment before its frame header gives a length no segment has.")
      const frame = code! >= FIRST_FRAME && code! <= LAST_FRAME && !NO_FRAME.has(code!)
      if (!frame && (code !== APPLICATION_1 || described)) {
        cursor.skip(length - LENGTH_BYTES)
        continue
      }
      const segment = await cursor.take(length - LENGTH_BYTES)
      if (frame) {
        const stored = frameOf(code!, segment)
        const how = orientation ?? ORIENTATIONS[1]!
        return { ...stored, orientation: how, shown: turned(stored, how) }
      }
      // The first segment of Exif data is the one that describes the picture.
      described = holds(segment, EXIF_START)
      orientation = ORIENTATIONS[exifOrientation(segment) ?? 1]
    }
  })
}
