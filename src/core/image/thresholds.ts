import { hexOf, parseHex } from "./hex"
import {
  THRESHOLD_BOXES,
  type ImageBox,
  type ImageReadInput,
  type ImageReadOutput,
  type ImageThreshold,
  type ThresholdName,
} from "./schemas"

/** What a call's thresholds are held against: the parts of a result that were measured. */
export type Measured = Pick<ImageReadOutput, "size_bytes" | "alpha" | "key_colors" | "palette" | "contrast" | "absent">

/** The number a threshold is held against, or the reason it was not taken. */
type Taken = number | string

/** Why a number that is taken from the pixels is not given where they were not read. */
const NOT_READ = "The pixels were not read."

/** A number that is at most its threshold. */
const atMost = (measured: number, given: number) => measured <= given

/** A number that is at least its threshold. */
const atLeast = (measured: number, given: number) => measured >= given

/** When a number meets each threshold. */
const MEETS: Readonly<Record<ThresholdName, (measured: number, given: number) => boolean>> = {
  max_size_bytes: atMost,
  min_margin: atLeast,
  max_offset: atMost,
  "key_colors.max_pixels": atMost,
  "palette.max_off": atMost,
  min_contrast: atLeast,
}

/** The answer to one threshold. */
function answer(name: ThresholdName, given: number, taken: Taken, of?: string): ImageThreshold {
  return {
    name,
    ...(of === undefined ? {} : { of }),
    given,
    ...(typeof taken === "string"
      ? { absent: { measured: taken } }
      : { measured: taken, met: MEETS[name](taken, given) }),
  }
}

/** The answer to a threshold on the bytes a file takes. */
export function sizeAnswer(given: number, sizeBytes: number): ImageThreshold {
  return answer("max_size_bytes", given, sizeBytes)
}

/** The least of a box's four margins. */
const leastMargin = ({ margins: { left, top, right, bottom } }: ImageBox) => Math.min(left, top, right, bottom)

/** The larger of a box's offset to the side and its offset up or down, whichever way each lies. */
const largerOffset = ({ offset: { x, y } }: ImageBox) => Math.max(Math.abs(x), Math.abs(y))

/** The answers to the thresholds on where the subject's box sits: its margin, then its offset. */
function boxAnswers({ alpha_at_least, min_margin, max_offset }: ImageReadInput, { alpha }: Measured): ImageThreshold[] {
  const [whole, reaching] = THRESHOLD_BOXES
  const of = alpha_at_least === undefined ? whole : reaching
  const box = alpha?.[of]
  // A box the pixels do not give has its reason in `alpha` itself.
  const taken = (number: (box: ImageBox) => number): Taken => {
    if (alpha === undefined) return NOT_READ
    return box === undefined ? alpha.absent![of]! : number(box)
  }
  return [
    ...(min_margin === undefined ? [] : [answer("min_margin", min_margin, taken(leastMargin), of)]),
    ...(max_offset === undefined ? [] : [answer("max_offset", max_offset, taken(largerOffset), of)]),
  ]
}

/** The answers to the thresholds of the key colors, in the call's order. */
function keyColorAnswers({ key_colors = [] }: ImageReadInput, measured: Measured): ImageThreshold[] {
  return key_colors.flatMap(({ hex, max_pixels }, index) => {
    if (max_pixels === undefined) return []
    const found = measured.key_colors?.[index]
    const taken = found === undefined ? NOT_READ : found.opaque + found.partial
    return [answer("key_colors.max_pixels", max_pixels, taken, hexOf(parseHex(hex)))]
  })
}

/** The answer to the threshold of the palette. */
function paletteAnswers({ palette }: ImageReadInput, measured: Measured): ImageThreshold[] {
  if (palette?.max_off === undefined) return []
  const off = measured.palette?.off
  return [answer("palette.max_off", palette.max_off, off === undefined ? NOT_READ : off.opaque + off.partial)]
}

/** The answers to the threshold of the contrast: one for each backdrop, in the call's order. */
function contrastAnswers({ backdrops = [], min_contrast }: ImageReadInput, measured: Measured): ImageThreshold[] {
  if (min_contrast === undefined) return []
  const { alpha, contrast, absent } = measured
  if (contrast !== undefined) {
    return contrast.against.map(({ backdrop, ratio }) => answer("min_contrast", min_contrast, ratio, backdrop))
  }
  const reason = alpha === undefined ? NOT_READ : absent!.contrast!
  return backdrops.map((backdrop) => answer("min_contrast", min_contrast, reason, hexOf(parseHex(backdrop))))
}

/**
 * The answer to each threshold a call gives, in the order: the file's size, the margin and the offset of the box,
 * each key color in the call's order, the palette, each backdrop in the call's order. None where the call gives
 * no threshold.
 */
export function thresholdsOf(args: ImageReadInput, measured: Measured): ImageThreshold[] | undefined {
  const { max_size_bytes } = args
  const answers = [
    ...(max_size_bytes === undefined ? [] : [sizeAnswer(max_size_bytes, measured.size_bytes)]),
    ...boxAnswers(args, measured),
    ...keyColorAnswers(args, measured),
    ...paletteAnswers(args, measured),
    ...contrastAnswers(args, measured),
  ]
  return answers.length === 0 ? undefined : answers
}
