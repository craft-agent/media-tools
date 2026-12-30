import { ToolError } from "../../errors"
import { KIND_NAMES } from "../../file/kinds"
import { ENCODED_FORMATS, type Chroma, type EncodedFormat } from "../../pixels/encode"
import type { ImageCreateInput } from "./schemas"

/** How a call asks for its file to be written, as executed: what its format takes, checked. */
export type Encoding =
  | { format: "png" }
  | { format: "webp"; lossless: true }
  | { format: "webp"; quality: number }
  | { format: "webp"; quality_min: number; quality_max: number }
  | { format: "jpeg"; quantizer: number; chroma: Chroma }
  | { format: "jpeg"; quantizer_min: number; quantizer_max: number; chroma: Chroma }

/** The number that says how fine each format is written, by the name its arguments start with. */
const SCALES = { webp: "quality", jpeg: "quantizer" } as const satisfies Record<EncodedFormat, string>

/** One of {@link SCALES}. */
type Scale = (typeof SCALES)[EncodedFormat]

/** The arguments each format written by ffmpeg takes, in the order a refusal looks at them. */
const TAKEN: Readonly<Record<EncodedFormat, readonly (keyof ImageCreateInput)[]>> = {
  webp: ["lossless", "quality", "quality_min", "quality_max"],
  jpeg: ["quantizer", "quantizer_min", "quantizer_max", "chroma"],
}

/** The arguments of a WebP's quality, which one written without loss takes none of. */
const QUALITY_ARGUMENTS = ["quality", "quality_min", "quality_max"] as const

/** The refusal of an encoding that cannot be executed, by the argument that is wrong or missing. */
function refused(argument: keyof ImageCreateInput, message: string): ToolError {
  return new ToolError("invalid_argument", message, { details: { argument } })
}

/** Refuses an argument of another format than the one the call asks for. */
function refuseOthers(args: ImageCreateInput): void {
  for (const format of ENCODED_FORMATS) {
    if (format === args.format) continue
    const other = TAKEN[format].find((argument) => args[argument] !== undefined)
    if (other !== undefined) {
      throw refused(other, `\`${other}\` is for a ${KIND_NAMES[format]}, and the format is \`${args.format}\`.`)
    }
  }
}

/** The range a call gives of a scale, checked, and nothing where it gives neither end. */
function rangeOf(args: ImageCreateInput, scale: Scale): { min: number; max: number } | undefined {
  const ends = [`${scale}_min`, `${scale}_max`] as const
  const given = ends.find((end) => args[end] !== undefined)
  if (given === undefined) return undefined
  if (args[scale] !== undefined) throw refused(given, `\`${scale}\` and a range of it are not given together.`)
  const missing = ends.find((end) => args[end] === undefined)
  if (missing !== undefined) {
    throw refused(missing, `A range needs both \`${ends[0]}\` and \`${ends[1]}\`, and the call gives one.`)
  }
  const [min, max] = [args[ends[0]]!, args[ends[1]]!]
  if (min > max) {
    throw refused(ends[0], `\`${ends[0]}\` is ${min} and \`${ends[1]}\` is ${max}: the first is at most the second.`)
  }
  if (args.max_size_bytes === undefined) {
    const said = `A range of \`${scale}\` is searched under \`max_size_bytes\`, which the call does not give.`
    throw refused("max_size_bytes", said)
  }
  return { min, max }
}

/** The encoding of a call as it is executed. One that cannot be executed is refused. */
export function encodingOf(args: ImageCreateInput): Encoding {
  refuseOthers(args)
  const { format, lossless, quality, quantizer, chroma } = args
  if (format === "png") return { format }
  if (format === "webp" && lossless) {
    const extra = QUALITY_ARGUMENTS.find((argument) => args[argument] !== undefined)
    if (extra !== undefined) throw refused(extra, `A WebP without loss takes no \`${extra}\`.`)
    return { format, lossless }
  }
  const range = rangeOf(args, SCALES[format])
  if (format === "webp") {
    if (range !== undefined) return { format, quality_min: range.min, quality_max: range.max }
    if (quality !== undefined) return { format, quality }
    throw refused("quality", "A WebP needs `lossless` or `quality`: none is assumed.")
  }
  if (range === undefined && quantizer === undefined) {
    throw refused("quantizer", "A JPEG needs `quantizer`: none is assumed.")
  }
  if (chroma === undefined) throw refused("chroma", "A JPEG needs `chroma`: none is assumed.")
  if (range !== undefined) return { format, quantizer_min: range.min, quantizer_max: range.max, chroma }
  return { format, quantizer: quantizer!, chroma }
}
