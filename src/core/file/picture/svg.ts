import type { ByteSource } from "../source"
import { rootOf, textOf } from "../tell/svg"
import { unfit } from "./error"

/**
 * What the root element of an SVG writes of its size, as text: an SVG has no pixels until it is drawn, and a length
 * such as `20mm` is no count of them. A value is given only where it is a length, or four numbers for the box, so
 * no other text of the file reaches a result.
 */
export type SvgHeader = {
  width?: string
  height?: string
  view_box?: string
  /** Why a value is not given, by its name: the root element writes none, or writes what is no such value. */
  absent?: Partial<Record<"width" | "height" | "view_box", string>>
}

/** The most characters a value that is read has: a length and a box of four numbers are far shorter. */
const MAX_VALUE_LENGTH = 200

/** The white space of XML, which is what separates the numbers of a box: no other space does. */
const SPACE_CLASS = String.raw`[ \t\r\n]`

/** A number as an SVG writes one. */
const NUMBER = String.raw`[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?`

/** A length: a number, and the unit it may carry, in letters of either case. */
const LENGTH = new RegExp(String.raw`^${NUMBER}(?:px|pt|pc|mm|cm|in|em|ex|rem|ch|vw|vh|vmin|vmax|q|%)?$`, "i")

/** The box of an SVG's own coordinates: four numbers, with white space or a comma between them. */
const VIEW_BOX = new RegExp(String.raw`^${NUMBER}(?:(?:${SPACE_CLASS}*,${SPACE_CLASS}*|${SPACE_CLASS}+)${NUMBER}){3}$`)

/** The white space around a value, which is no part of it. */
const AROUND = new RegExp(String.raw`^${SPACE_CLASS}+|${SPACE_CLASS}+$`, "g")

/** A character written by its number, in decimal or after an `x` in hexadecimal. */
const CHARACTER_REFERENCE = /&#(x[0-9a-fA-F]{1,6}|[0-9]{1,7});/g

/** The largest number a character has. */
const LAST_CODE_POINT = 0x10_ffff

/** What stands between the attributes of a start tag, one attribute, and how a start tag ends: each from a place on. */
const SPACE = new RegExp(String.raw`${SPACE_CLASS}*`, "y")
const NAME_CLASS = String.raw`[^ \t\r\n=/>"']`
const EQUALS = String.raw`${SPACE_CLASS}*=${SPACE_CLASS}*`
const ATTRIBUTE = new RegExp(String.raw`(${NAME_CLASS}+)${EQUALS}(?:"([^"]*)"|'([^']*)')`, "y")
const TAG_END = /\/?>/y

/** The start of an attribute that the end of the text cuts: a name, and what follows it as far as the text goes. */
const UNFINISHED = new RegExp(String.raw`${NAME_CLASS}*${SPACE_CLASS}*(?:=${SPACE_CLASS}*(?:"[^"]*|'[^']*)?)?$`, "y")

/** What `pattern` matches in `text` from `at` on, and nothing when it matches elsewhere or not at all. */
function matchAt(pattern: RegExp, text: string, at: number): RegExpExecArray | null {
  pattern.lastIndex = at
  return pattern.exec(text)
}

/**
 * The attributes of the start tag that goes on at `after`: each name with the value it is written with first.
 * `unfinished` when the text ends before the tag does, and undefined when the tag holds what is no attribute.
 */
function attributesOf(text: string, after: number): Map<string, string> | "unfinished" | undefined {
  const attributes = new Map<string, string>()
  for (let at = after; ;) {
    const space = matchAt(SPACE, text, at)?.[0].length ?? 0
    at += space
    if (matchAt(TAG_END, text, at) !== null) return attributes
    const attribute = matchAt(ATTRIBUTE, text, at)
    if (attribute === null) return matchAt(UNFINISHED, text, at) === null ? undefined : "unfinished"
    // White space stands before every attribute.
    if (space === 0) return undefined
    const [whole, name, double, single] = attribute
    if (!attributes.has(name!)) attributes.set(name!, double ?? single ?? "")
    at += whole.length
  }
}

/**
 * A value as XML reads it: the characters written by their numbers are those characters, and the white space
 * around it is no part of it. A name that stands for a character is left as it is written: no length holds one.
 */
function valueOf(written: string): string {
  const read = written.replace(CHARACTER_REFERENCE, (reference: string, code: string) => {
    const point = code.startsWith("x") ? Number.parseInt(code.slice(1), 16) : Number.parseInt(code, 10)
    return point > 0 && point <= LAST_CODE_POINT ? String.fromCodePoint(point) : reference
  })
  return read.replace(AROUND, "")
}

/** The attributes that are read, each with the name a result gives it and what its value must be. */
const READ = [
  { attribute: "width", name: "width", shape: LENGTH, what: "length" },
  { attribute: "height", name: "height", shape: LENGTH, what: "length" },
  { attribute: "viewBox", name: "view_box", shape: VIEW_BOX, what: "box of four numbers" },
] as const

/**
 * Reads what the root element of an SVG writes of its size, from the head of the file. Nothing is drawn, and
 * nothing the file refers to is looked at. A start tag that does not end within the head is not read: of a file
 * that goes on past it, since no more is read; of one that ends there, since it is no start tag.
 */
export function readSvg(head: Uint8Array, source: ByteSource): SvgHeader {
  const longer = source.size > head.length
  const text = textOf(head, longer)
  const root = text === undefined ? undefined : rootOf(text)
  const attributes = root === undefined ? undefined : attributesOf(text!, root.after)
  if (attributes === "unfinished" && longer) {
    throw unfit(
      `The start tag of its root element does not end within the first ${head.length} bytes, and no more are read.`,
    )
  }
  if (attributes === undefined || attributes === "unfinished") {
    throw unfit("The start tag of its root element does not end as a start tag does.")
  }
  const header: SvgHeader = {}
  const absent: NonNullable<SvgHeader["absent"]> = {}
  for (const { attribute, name, shape, what } of READ) {
    const written = attributes.get(attribute)
    const value = written === undefined || written.length > MAX_VALUE_LENGTH ? undefined : valueOf(written)
    if (written === undefined) absent[name] = `The root element writes no \`${attribute}\`.`
    else if (value !== undefined && shape.test(value)) header[name] = value
    else absent[name] = `The root element writes a \`${attribute}\` that is no ${what}.`
  }
  return Object.keys(absent).length > 0 ? { ...header, absent } : header
}
