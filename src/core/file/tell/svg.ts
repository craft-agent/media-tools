import type { Rule } from "./rule"

/** The name of the root element of an SVG. */
const ROOT_NAME = "svg"

/** A part of a text that starts with one mark and ends with another. */
type Part = { start: string; end: string }

/** The parts that may stand before a root element; a document type ends as `afterDocType` has it. */
const INSTRUCTION: Part = { start: "<?", end: "?>" }
const COMMENT: Part = { start: "<!--", end: "-->" }
const DOC_TYPE_START = "<!DOCTYPE"

/** The characters XML counts as white space. */
const WHITE_SPACE = new Set([" ", "\t", "\r", "\n"])

/** How a declaration or a processing instruction goes on after `<?`: with the name of what it is for. */
const INSTRUCTION_TARGET = /[^\s?]/

/** The most characters of a start tag that are looked at for its name. */
const NAME_WINDOW = 256

/**
 * The name an element's start tag gives, where one stands at the head of the text: what lies between `<` and the
 * white space, the `/` or the `>` that ends a name. The end must be there, or what was read could be the start of
 * a longer name.
 */
const START_TAG = /^<([^\s/>]+)[\s/>]/

/**
 * The text of the bytes as UTF-8, without a byte order mark, or undefined when they are no UTF-8. Where the bytes
 * are the head of a longer file (`cut`), a character their end cuts is left out; where they are the whole file, a
 * character that does not end makes them no UTF-8.
 */
export function textOf(bytes: Uint8Array, cut: boolean): string | undefined {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: cut })
  } catch {
    return undefined
  }
}

/** Where a part that starts at `at` ends, or undefined when the text ends first. */
function endOf(text: string, at: number, part: Part): number | undefined {
  const end = text.indexOf(part.end, at + part.start.length)
  return end < 0 ? undefined : end + part.end.length
}

/** The comment, the declaration or the processing instruction that starts at `at`, where one does. */
function partAt(text: string, at: number): Part | undefined {
  if (text.startsWith(COMMENT.start, at)) return COMMENT
  const instruction =
    text.startsWith(INSTRUCTION.start, at) && INSTRUCTION_TARGET.test(text[at + INSTRUCTION.start.length] ?? "")
  return instruction ? INSTRUCTION : undefined
}

/**
 * Where a document type that starts at `at` ends: at the first `>` that stands in no quoted text and in no
 * internal subset, which brackets hold. A comment and a processing instruction of the subset are passed whole,
 * since their brackets and quotes are text. Undefined when no white space follows `<!DOCTYPE`, or when the text
 * ends first.
 */
function afterDocType(text: string, at: number): number | undefined {
  if (!WHITE_SPACE.has(text[at + DOC_TYPE_START.length] ?? "")) return undefined
  let quote: string | undefined
  let depth = 0
  for (let index = at + DOC_TYPE_START.length; index < text.length; index++) {
    const letter = text[index]!
    const part = quote === undefined && depth > 0 ? partAt(text, index) : undefined
    if (part !== undefined) {
      const end = endOf(text, index, part)
      if (end === undefined) return undefined
      index = end - 1
    } else if (quote !== undefined) {
      if (letter === quote) quote = undefined
    } else if (letter === '"' || letter === "'") quote = letter
    else if (letter === "[") depth++
    else if (letter === "]") depth--
    else if (letter === ">" && depth <= 0) return index + 1
  }
  return undefined
}

/** A root element as it was found: its name, and where its start tag goes on after the name. */
export type RootStart = { name: string; after: number }

/**
 * Finds the root element of an XML text: what follows the white space, the XML declaration and the processing
 * instructions, the comments and the document type it may start with. Undefined when something else stands there,
 * or when the text ends before the root element's name does.
 */
export function rootOf(text: string): RootStart | undefined {
  let at = 0
  for (;;) {
    while (WHITE_SPACE.has(text[at] ?? "")) at++
    const part = partAt(text, at)
    let next: number | undefined
    if (part !== undefined) next = endOf(text, at, part)
    else if (text.startsWith(DOC_TYPE_START, at)) next = afterDocType(text, at)
    else break
    if (next === undefined) return undefined
    at = next
  }
  const name = START_TAG.exec(text.slice(at, at + NAME_WINDOW))?.[1]
  return name === undefined ? undefined : { name, after: at + 1 + name.length }
}

/**
 * A file is an SVG when it is UTF-8 text whose root element is named `svg`, with no prefix, and is found within
 * the head of the file. No signature tells one: an SVG is text, and may start with a declaration, a comment or a
 * document type.
 */
export const svg: Rule = (head, source) => {
  const text = textOf(head, source.size > head.length)
  return text !== undefined && rootOf(text)?.name === ROOT_NAME ? { kind: "svg" } : undefined
}
