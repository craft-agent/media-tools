import { existsSync, readFileSync } from "node:fs"
import { dirname, relative, resolve, sep } from "node:path"

/**
 * The skills that document no tool, in the order of their folders: each holds what an agent needs in order to
 * decide, and they are all the skills that link to no toolset. One that is added is named here in the same change.
 */
export const NO_TOOL_SKILLS: readonly string[] = [
  "media-creative-direction",
  "media-motion-craft",
  "media-motion-vocabulary",
  "media-sound-craft",
  "media-visual-craft",
]

/** A Markdown heading that opens with `#` signs: the first group is its text. */
const ATX_HEADING = /^ {0,3}#{1,6}[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/

/** A line that opens or closes a fenced code block. */
const FENCE = /^\s*(```|~~~)/

/** A run of inline code, between as many backticks as open it. */
const INLINE_CODE = /(`+)[^`]*?\1/g

/** A Markdown link, whose first group is its target. */
const LINK = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g

/** A link target outside the package: one with a scheme (`https:`, `mailto:`), or a protocol-relative URL. */
const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i

/** What a heading's anchor drops: everything but letters, marks, digits, spaces, `-` and `_`. */
const DROPPED_FROM_ANCHOR = /[^\p{L}\p{M}\p{N} _-]/gu

/** What a name starts with where it is read as a word, and what must not stand before it there. */
const WORD_START = /^[a-z0-9]/
const BEFORE_A_WORD = "(?<![a-z0-9])"

/** The characters a regular expression reads as more than themselves. */
const SPECIAL = /[.*+?^${}()|[\]\\]/g

/** The lines of a Markdown text that stand outside fenced code. */
function unfenced(markdown: string): string[] {
  let fenced = false
  return markdown.split(/\r?\n/).filter((line) => {
    if (FENCE.test(line)) {
      fenced = !fenced
      return false
    }
    return !fenced
  })
}

/** A Markdown text without its fenced code and its inline code, where a link is no link. */
export function proseOf(markdown: string): string {
  return unfenced(markdown).join("\n").replace(INLINE_CODE, "")
}

/** The text of each heading of a Markdown text, in order, leaving out what fenced code holds. */
function headingsOf(markdown: string): string[] {
  return unfenced(markdown).flatMap((line) => {
    const found = ATX_HEADING.exec(line)
    return found === null ? [] : [found[1]!]
  })
}

/**
 * The anchors a page of Markdown gives its headings, by the rule GitHub follows: lower case, punctuation dropped,
 * each space a `-`, and a repeat numbered `-1`, `-2`.
 */
function anchorsOf(headings: readonly string[]): string[] {
  const seen = new Map<string, number>()
  return headings.map((heading) => {
    const base = heading.toLowerCase().replace(DROPPED_FROM_ANCHOR, "").replaceAll(" ", "-")
    const count = seen.get(base) ?? 0
    seen.set(base, count + 1)
    return count === 0 ? base : `${base}-${count}`
  })
}

/**
 * What is wrong with each relative link of a Markdown file of a skill: it leaves the skill's folder, or its file
 * or its heading is not there. A link to the web is not followed.
 */
export function brokenLinks(path: string, skillDir: string): string[] {
  const links = [...proseOf(readFileSync(path, "utf8")).matchAll(LINK)].map((match) => match[1]!)
  return links.flatMap((link) => {
    if (EXTERNAL.test(link)) return []
    const [file, anchor] = link.split("#")
    const target = file === "" ? path : resolve(dirname(path), decodeURI(file!))
    const inside = relative(skillDir, target)
    if (inside === ".." || inside.startsWith(`..${sep}`)) return [`${link}: leaves the skill's folder`]
    if (!existsSync(target)) return [`${link}: no such file`]
    if (anchor === undefined || !target.endsWith(".md")) return []
    const anchors = anchorsOf(headingsOf(readFileSync(target, "utf8")))
    return anchors.includes(decodeURI(anchor)) ? [] : [`${link}: no such heading`]
  })
}

/**
 * Whether a text holds a name, in any case. A name that starts with a letter or a digit is read where a word
 * starts with it, so that `veo` is not found in `alveolar`; any other, such as a path, is read anywhere.
 */
export function names(text: string, name: string): boolean {
  const [lowered, wanted] = [text.toLowerCase(), name.toLowerCase()]
  if (!WORD_START.test(wanted)) return lowered.includes(wanted)
  return new RegExp(`${BEFORE_A_WORD}${wanted.replace(SPECIAL, "\\$&")}`).test(lowered)
}
