import { RGBA_BYTES } from "../rgba"

/**
 * The layouts of a frame the package makes pixels of, as a decoder gives them: "The package makes 8-bit RGBA of
 * those planes itself" in `docs/conventions.md` says which and why. Each is told by the name ffprobe gives it,
 * and a layout that is not here is not guessed at.
 */

/** Where the red, the green, the blue and the alpha of a pixel stand among four bytes, or among four planes. */
export type ChannelOrder = { red: number; green: number; blue: number; alpha: number }

/** The range the luma and the color of a frame are stored in. */
export type FrameRange = "full" | "limited"

/** How the bytes of a frame are laid out. */
export type FrameLayout =
  /** One byte a pixel, which is its red, its green and its blue. */
  | { kind: "gray" }
  /** Four bytes a pixel. */
  | { kind: "packed"; order: ChannelOrder }
  /** Four planes of the picture's size, one after another. */
  | { kind: "planes"; order: ChannelOrder }
  /**
   * A plane of luma, two of color, each holding a sample for `across` pixels of a row and `down` of a column,
   * and after them a plane of alpha where the layout has one.
   */
  | { kind: "luma_color"; across: 1 | 2; down: 1 | 2; alpha: boolean; range: FrameRange }

/** A layout of a plane of luma and two of color. */
export type LumaColor = Extract<FrameLayout, { kind: "luma_color" }>

/** What ffprobe says of how a frame is stored, each as the word it printed, where it printed one. */
export type FrameWords = {
  /** `pix_fmt`: the layout. */
  layout: string
  /** `color_range`. */
  range?: string
  /** `color_space`: the matrix luma and color were made by. */
  matrix?: string
  /** `chroma_location`: where a sample of color lies among the pixels it covers. */
  siting?: string
}

/** ffprobe's words for the two ranges. A word a file's header gave is looked up in a map, which holds no other name. */
const RANGE_OF: ReadonlyMap<string, FrameRange> = new Map([
  ["pc", "full"],
  ["tv", "limited"],
])

/** ffprobe's two words for the matrix of BT.601, the one the package converts by: that of 625 lines and that of 525. */
const BT601: ReadonlySet<string> = new Set(["bt470bg", "smpte170m"])

/** ffprobe's words for color that lies in the middle of the pixels it covers, and for color it does not site. */
const MIDDLE: ReadonlySet<string> = new Set(["center", "unspecified"])

/** A layout of luma and color by its name, before its range is told: the range the name fixes, where it fixes one. */
type Named = Exclude<FrameLayout, LumaColor> | (Omit<LumaColor, "range"> & { range?: FrameRange })

/** The layouts by ffprobe's names. A name with a `j` is of full range by the name itself. */
const LAYOUTS: ReadonlyMap<string, Named> = new Map<string, Named>([
  ["gray", { kind: "gray" }],
  ["argb", { kind: "packed", order: { alpha: 0, red: 1, green: 2, blue: 3 } }],
  ["bgra", { kind: "packed", order: { blue: 0, green: 1, red: 2, alpha: 3 } }],
  ["gbrap", { kind: "planes", order: { green: 0, blue: 1, red: 2, alpha: 3 } }],
  ["yuvj444p", { kind: "luma_color", across: 1, down: 1, alpha: false, range: "full" }],
  ["yuvj422p", { kind: "luma_color", across: 2, down: 1, alpha: false, range: "full" }],
  ["yuvj420p", { kind: "luma_color", across: 2, down: 2, alpha: false, range: "full" }],
  ["yuv420p", { kind: "luma_color", across: 2, down: 2, alpha: false }],
  ["yuva420p", { kind: "luma_color", across: 2, down: 2, alpha: true }],
])

/** A layout the package reads, or the sentence that says why it reads none: it names what ffprobe said. */
export type LayoutRead = { layout: FrameLayout } | { unknown: string }

/**
 * The layout ffprobe's words name. A name that is not on the list, a range the layout is not read in, a matrix
 * other than BT.601 and color sited elsewhere than in the middle of its pixels each give a sentence instead.
 */
export function layoutOf(words: FrameWords): LayoutRead {
  const named = LAYOUTS.get(words.layout)
  if (named === undefined) {
    return { unknown: `ffprobe names the layout ${words.layout}, which is none the package makes pixels of.` }
  }
  const stray = (what: string, word: string) =>
    `ffprobe names the ${what} ${word} for the layout ${words.layout}, which the package does not read it by.`
  const said = words.range === undefined ? undefined : RANGE_OF.get(words.range)
  if (words.range !== undefined) {
    // A name with a `j` says the range itself. Gray, and red, green and blue, are read as the whole range of a
    // byte, which is how they are made pixels.
    const fixed = named.kind === "luma_color" ? named.range : "full"
    if (said === undefined || (fixed !== undefined && fixed !== said)) return { unknown: stray("range", words.range) }
  }
  if (named.kind !== "luma_color") return { layout: named }
  const range = named.range ?? said
  if (range === undefined) return { unknown: `ffprobe names no range for the layout ${words.layout}.` }
  if (words.matrix === undefined) return { unknown: `ffprobe names no matrix for the layout ${words.layout}.` }
  if (!BT601.has(words.matrix)) return { unknown: stray("matrix", words.matrix) }
  const halved = named.across === 2 || named.down === 2
  if (halved && words.siting !== undefined && !MIDDLE.has(words.siting)) {
    return { unknown: stray("siting of color", words.siting) }
  }
  return { layout: { ...named, range } }
}

/** The samples a plane of color holds along a side of `side` pixels, each covering `pixels` of them. */
export function colorSide(side: number, pixels: 1 | 2): number {
  return Math.ceil(side / pixels)
}

/** The bytes one frame of a layout takes. */
export function frameBytes(layout: FrameLayout, width: number, height: number): number {
  const pixels = width * height
  switch (layout.kind) {
    case "gray":
      return pixels
    case "packed":
    case "planes":
      return pixels * RGBA_BYTES
    case "luma_color": {
      const color = colorSide(width, layout.across) * colorSide(height, layout.down)
      return pixels + 2 * color + (layout.alpha ? pixels : 0)
    }
  }
}
