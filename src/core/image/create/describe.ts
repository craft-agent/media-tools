import { basename, resolve } from "node:path"
import { sizeFact } from "../../facts"
import type { Size } from "../../file/picture/types"
import type { CallDescription, CallValue, ToolContext } from "../../tool"
import type { Translations } from "../../words"
import { encodingOf, type Encoding } from "./encoding"
import { operationsOf, type Operation } from "./operations"
import type { ImageCreateInput } from "./schemas"

/** An operation as a person reads it: its name and, in brackets, its values, a width and a height as one size. */
function lineOf({ op, ...values }: Operation): string {
  const said = Object.entries(values).flatMap(([name, value]) => {
    if (name === "height") return []
    return [name === "width" ? `${value}x${(values as Size).height}` : String(value)]
  })
  return said.length === 0 ? op : `${op} (${said.join(", ")})`
}

/** The operations of a call: as executed, or by name alone where that cannot be told. */
function listOf(given: NonNullable<ImageCreateInput["operations"]>): string {
  try {
    return operationsOf(given).map(lineOf).join(", ")
  } catch {
    return given.map(({ op }) => op).join(", ")
  }
}

/** What a call does to the picture: how many operations, before they are listed, since a long value is cut. */
function operationsSaid(given: ImageCreateInput["operations"]): CallValue {
  if (given === undefined || given.length === 0) return { text: "none" }
  return { text: "{count}: {list}", values: { count: given.length, list: listOf(given) } }
}

/** How the file is written: its format, and for one ffmpeg writes what the call asks of the encoder. */
function formatSaid(args: ImageCreateInput): string | CallValue {
  let encoding: Encoding
  try {
    encoding = encodingOf(args)
  } catch {
    return args.format
  }
  if (encoding.format === "png") return encoding.format
  const { format } = encoding
  if (encoding.format === "webp") {
    if ("lossless" in encoding) return { text: "{format}, without loss", values: { format } }
    if ("quality" in encoding) {
      return { text: "{format}, quality {quality}", values: { format, quality: encoding.quality } }
    }
    const { quality_min: from, quality_max: to } = encoding
    return { text: "{format}, quality {from} to {to} under the cap", values: { format, from, to } }
  }
  const full = encoding.chroma === "full"
  if ("quantizer" in encoding) {
    const text = full
      ? "{format}, quantizer {quantizer}, color at full resolution"
      : "{format}, quantizer {quantizer}, color at half resolution"
    return { text, values: { format, quantizer: encoding.quantizer } }
  }
  const { quantizer_min: from, quantizer_max: to } = encoding
  const text = full
    ? "{format}, quantizer {from} to {to} under the cap, color at full resolution"
    : "{format}, quantizer {from} to {to} under the cap, color at half resolution"
  return { text, values: { format, from, to } }
}

/** What a person approving a call of the image write is shown. */
export function describeCreate(args: ImageCreateInput, ctx: Pick<ToolContext, "cwd">): CallDescription {
  const { operations, max_size_bytes } = args
  const path = resolve(ctx.cwd, args.path)
  return {
    headline: { text: "About to write an image from {source}", values: { source: basename(path) } },
    facts: [
      { label: "Source", value: path },
      { label: "Operations", value: operationsSaid(operations) },
      { label: "Format", value: formatSaid(args) },
      ...(max_size_bytes === undefined ? [] : [{ label: "Cap", value: sizeFact(max_size_bytes).value }]),
      { label: "Files", value: { text: "{count} file", values: { count: 1 } } },
    ],
  }
}

/** The translations of the title, the intent and the words of {@link describeCreate}. */
export const CREATE_TRANSLATIONS: Translations = {
  ja: {
    "Write a new image from one": "画像から新しい画像を書き出す",
    "About to write a new image from one": "画像から新しい画像を書き出そうとしています",
    "About to write an image from {source}": "{source} から画像を書き出そうとしています",
    Source: "入力",
    Operations: "操作",
    "{count}: {list}": "{count} 件: {list}",
    Format: "形式",
    "{format}, without loss": "{format}、ロスレス",
    "{format}, quality {quality}": "{format}、品質 {quality}",
    "{format}, quality {from} to {to} under the cap": "{format}、上限内で品質 {from}〜{to}",
    "{format}, quantizer {quantizer}, color at full resolution":
      "{format}、量子化スケール {quantizer}、色差はフル解像度",
    "{format}, quantizer {quantizer}, color at half resolution":
      "{format}、量子化スケール {quantizer}、色差は半分の解像度",
    "{format}, quantizer {from} to {to} under the cap, color at full resolution":
      "{format}、上限内で量子化スケール {from}〜{to}、色差はフル解像度",
    "{format}, quantizer {from} to {to} under the cap, color at half resolution":
      "{format}、上限内で量子化スケール {from}〜{to}、色差は半分の解像度",
    Cap: "上限",
    Files: "ファイル",
    "{count} file": "{count} 個",
    none: "なし",
  },
}
