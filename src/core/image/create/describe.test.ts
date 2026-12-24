import { describe, expect, test } from "bun:test"
import { resolve } from "node:path"
import { ALL_TRANSLATIONS } from "../../../words"
import { FACT_TRANSLATIONS } from "../../facts"
import { imageCreate } from "../create"
import { CREATE_TRANSLATIONS, describeCreate } from "./describe"
import type { ImageCreateInput } from "./schemas"

/** The canvas and the place of the fits. */
const CANVAS = { width: 512, height: 512, place: "middle" } as const

/** A call with every kind of operation and every way of fitting. */
const EVERY: ImageCreateInput["operations"] = [
  { op: "turn" },
  { op: "crop", x: 2, y: 1, width: 5, height: 4 },
  { op: "trim" },
  { op: "fit", mode: "contain", ...CANVAS, fill: "transparent", rule: "catmull_rom" },
  { op: "fit", mode: "cover", ...CANVAS, rule: "box" },
  { op: "fit", mode: "pad", ...CANVAS, fill: "#FFFFFF" },
  { op: "remove", color: "#10C840", by: "flood" },
  { op: "flatten", color: "#FFFFFF" },
]

/** The cap a range of the calls is searched under. */
const CAP = { max_size_bytes: 1_000 }

/** Each way a file ffmpeg writes is asked for, with what a person is shown of its format and the Japanese of it. */
const ENCODINGS: [
  text: string,
  japanese: string,
  args: Omit<ImageCreateInput, "path">,
  values: Record<string, string | number>,
][] = [
  ["{format}, without loss", "{format}、ロスレス", { format: "webp", lossless: true }, { format: "webp" }],
  [
    "{format}, quality {quality}",
    "{format}、品質 {quality}",
    { format: "webp", quality: 80 },
    { format: "webp", quality: 80 },
  ],
  [
    "{format}, quality {from} to {to} under the cap",
    "{format}、上限内で品質 {from}〜{to}",
    { format: "webp", quality_min: 40, quality_max: 90, ...CAP },
    { format: "webp", from: 40, to: 90 },
  ],
  [
    "{format}, quantizer {quantizer}, color at full resolution",
    "{format}、量子化スケール {quantizer}、色差はフル解像度",
    { format: "jpeg", quantizer: 3, chroma: "full" },
    { format: "jpeg", quantizer: 3 },
  ],
  [
    "{format}, quantizer {quantizer}, color at half resolution",
    "{format}、量子化スケール {quantizer}、色差は半分の解像度",
    { format: "jpeg", quantizer: 3, chroma: "half" },
    { format: "jpeg", quantizer: 3 },
  ],
  [
    "{format}, quantizer {from} to {to} under the cap, color at full resolution",
    "{format}、上限内で量子化スケール {from}〜{to}、色差はフル解像度",
    { format: "jpeg", quantizer_min: 2, quantizer_max: 31, chroma: "full", ...CAP },
    { format: "jpeg", from: 2, to: 31 },
  ],
  [
    "{format}, quantizer {from} to {to} under the cap, color at half resolution",
    "{format}、上限内で量子化スケール {from}〜{to}、色差は半分の解像度",
    { format: "jpeg", quantizer_min: 2, quantizer_max: 31, chroma: "half", ...CAP },
    { format: "jpeg", from: 2, to: 31 },
  ],
]

/** The working directory of the calls. */
const CTX = { cwd: "/work" }

/** What a person is shown of a call in that directory. */
const shownOf = (args: ImageCreateInput) => describeCreate(args, CTX)

/** The value of the fact with a label. */
const factOf = (args: ImageCreateInput, label: string) =>
  shownOf(args).facts.find((fact) => fact.label === label)?.value

describe("what a person is shown of a call", () => {
  const call: ImageCreateInput = { path: "art/logo.png", format: "png", operations: EVERY }

  test("is a headline with the file's own name", () => {
    expect(shownOf(call).headline).toEqual({
      text: "About to write an image from {source}",
      values: { source: "logo.png" },
    })
    expect(shownOf({ ...call, path: "art/logo.png/../mark.png" }).headline?.values).toEqual({ source: "mark.png" })
  })

  test("is the source, the operations, the format and the count of files, in that order", () => {
    expect(shownOf(call).facts.map(({ label }) => label)).toEqual(["Source", "Operations", "Format", "Files"])
    expect(factOf(call, "Source")).toBe(resolve("/work", "art/logo.png"))
    expect(factOf({ ...call, path: "/art/logo.png" }, "Source")).toBe(resolve("/art/logo.png"))
    expect(factOf(call, "Format")).toBe("png")
    expect(factOf(call, "Files")).toEqual({ text: "{count} file", values: { count: 1 } })
  })

  test("is the count of the operations, then each kind by its name and what it takes", () => {
    expect(factOf(call, "Operations")).toEqual({
      text: "{count}: {list}",
      values: {
        count: 8,
        list: "turn, crop (2, 1, 5x4), trim (1), fit (contain, 512x512, middle, transparent, catmull_rom), fit (cover, 512x512, middle, box), fit (pad, 512x512, middle, #ffffff), remove (#10c840, 0, flood), flatten (#ffffff)",
      },
    })
  })

  test("is `none` where the call lists no operation", () => {
    for (const operations of [undefined, []]) {
      expect(factOf({ ...call, operations }, "Operations")).toEqual({ text: "none" })
    }
  })

  test("is the cap only where the call gives one, before the count of files", () => {
    expect(factOf(call, "Cap")).toBeUndefined()
    const capped = { ...call, max_size_bytes: 1_000 }
    expect(shownOf(capped).facts.map(({ label }) => label)).toEqual(["Source", "Operations", "Format", "Cap", "Files"])
    expect(factOf(capped, "Cap")).toEqual({ text: "{bytes} bytes", values: { bytes: 1_000 } })
  })

  test("is the names of operations the gate would refuse, without failing", () => {
    const operations: ImageCreateInput["operations"] = [{ op: "trim" }, { op: "crop" }]
    expect(factOf({ ...call, operations }, "Operations")).toEqual({
      text: "{count}: {list}",
      values: { count: 2, list: "trim, crop" },
    })
  })

  test.each(ENCODINGS)("says of the format what the call asks of the encoder: %s", (text, _, args, values) => {
    expect(factOf({ path: "a.png", ...args }, "Format")).toEqual({ text, values })
  })

  test("is the format alone where the encoding cannot be executed", () => {
    expect(factOf({ ...call, format: "webp" }, "Format")).toBe("webp")
    expect(factOf({ ...call, format: "jpeg", quantizer: 5 }, "Format")).toBe("jpeg")
    expect(factOf({ ...call, quality: 5 }, "Format")).toBe("png")
  })
})

describe("the words of the image write", () => {
  test("have their Japanese, each English text the tool writes", () => {
    const capped: ImageCreateInput = { path: "a.png", format: "png", max_size_bytes: 1 }
    const listed: ImageCreateInput = { path: "a.png", format: "png", operations: [{ op: "trim" }] }
    const english = [
      imageCreate.title,
      imageCreate.intent!,
      ...[capped, listed].flatMap((args) => {
        const { headline, facts } = shownOf(args)
        const words = facts.flatMap(({ label, value }) => [label, ...(typeof value === "string" ? [] : [value.text])])
        return [headline!.text, ...words]
      }),
    ]
    expect(english.filter((word) => ALL_TRANSLATIONS.ja![word] === undefined)).toEqual([])
  })

  test.each(ENCODINGS)("have their Japanese for the format: %s", (text, japanese) => {
    expect(ALL_TRANSLATIONS.ja![text]).toBe(japanese)
  })

  test("are merged into the package's, beside the shared facts", () => {
    expect(ALL_TRANSLATIONS.ja).toMatchObject({ ...FACT_TRANSLATIONS.ja, ...CREATE_TRANSLATIONS.ja })
  })
})
