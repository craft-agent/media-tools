import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"

/** The file of a skill that links its references, lists their names and holds the table of feel. */
const SKILL_FILE = "SKILL.md"
/** The folder of a skill that holds its references. */
const REFERENCES = "references"
/** What opens a section of a reference. */
const SECTION = "## "
/** The heading of the one section that holds no entries. */
const SOURCES = "Sources"
/** What opens an entry: a top-level list item that starts in bold. */
const ENTRY_OPEN = "- **"
/** The name an entry opens with, whatever follows it. */
const ENTRY_NAME = /^- \*\*([^*]+)\*\*/
/**
 * An entry's first line: the name, the alias in full-width parentheses and a full stop, after which the text
 * starts on this line or on the next.
 */
const ENTRY_HEAD = /^- \*\*[^*]+\*\*（([^（）]*)）\.(?: \S|$)/
/** How `SKILL.md` opens the list item that gives the names of a reference; the file is captured. */
const LISTED_FILE = new RegExp(String.raw`^- \[[^\]]+\]\(${REFERENCES}/([^)]+)\):`, "gm")
/** A kana or a CJK ideograph. */
const JAPANESE = /[\u3040-\u30ff\u4e00-\u9fff]/
/** The label of an entry's nested item. */
const LABEL = /^ {2}- ([A-Z][a-z ]*):/
/** What stands between the items of a list written in one line: names, labels or words of feel. */
const SEPARATOR = ", "
/** The label of the item that gives an entry's feel. */
const FEEL = "Feel"
/** The labels of an entry, in their order. */
const LABELS = [FEEL, "For", "Tell"].join(SEPARATOR)
/** What a `Feel` says when it names no word of feel. */
const BY_VALUES = "by its values"
/** The full stop that ends a list item. */
const FINAL_STOP = /\.$/
/** The header row of the table of feel. */
const FEEL_HEADER = /^\|\s*Feel\s*\|/
/** What opens a row of a table and parts its cells. */
const CELL_BAR = "|"
/** A name in bold, which may wrap over a line break. */
const BOLD = /\*\*([\s\S]+?)\*\*/g
/** The line that opens or closes a fenced code block. */
const FENCE = /^\s*(?:```|~~~)/
/** What opens and closes a code span. */
const CODE_MARK = "`"
/** A duration or a distance with its unit. */
const MEASURE = /\b\d+(?:\.\d+)?\s?(?:ms|px|fps)\b|\b\d+(?:\.\d+)?s\b/g

/** A run of a reference's lines: one entry, or what stands between entries. */
type Block = { entry?: string; lines: string[] }
/** A block that is an entry. */
type Entry = Required<Block>

/** The text with every run of whitespace made one space. */
function flatten(text: string): string {
  return text.replace(/\s+/g, " ").trim()
}

/** A list item made one line: its first line and those after it, up to the one that ends it. */
function itemText(first: string, rest: string[], ends: (line: string) => boolean): string {
  const item = [first]
  for (const line of rest) {
    if (ends(line)) break
    item.push(line)
  }
  return flatten(item.join("\n"))
}

/** A reference's path from the skill's folder. */
function referencePath(file: string): string {
  return `${REFERENCES}/${file}`
}

/** Cuts a reference into its blocks, in order and with no line left out. */
function blocksOf(text: string): Block[] {
  let block: Block = { lines: [] }
  const blocks = [block]
  let holdsEntries = false
  for (const line of text.split(/\r?\n/)) {
    const opensSection = line.startsWith(SECTION)
    if (opensSection) holdsEntries = line.slice(SECTION.length).trimEnd() !== SOURCES
    const opensEntry = holdsEntries && line.startsWith(ENTRY_OPEN)
    if (opensSection || opensEntry) {
      block = { lines: [], ...(opensEntry && { entry: ENTRY_NAME.exec(line)?.[1] ?? line }) }
      blocks.push(block)
    }
    block.lines.push(line)
  }
  return blocks
}

/** The words of the table of feel: the first cells under its header and rule rows. */
function feelWords(skill: string): string[] {
  const lines = skill.split(/\r?\n/)
  const header = lines.findIndex((line) => FEEL_HEADER.test(line))
  if (header < 0) return []
  const words: string[] = []
  for (const line of lines.slice(header + 2)) {
    if (!line.startsWith(CELL_BAR)) break
    words.push(line.split(CELL_BAR)[1]?.trim() ?? "")
  }
  return words
}

/** The names `SKILL.md` lists for a reference, or nothing when it has no list item ending in a full stop. */
function listedNames(skill: string, file: string): string[] {
  const opening = `- [${file}](${referencePath(file)}):`
  const lines = skill.split(/\r?\n/)
  const start = lines.findIndex((line) => line.startsWith(opening))
  if (start < 0) return []
  const first = (lines[start] ?? "").slice(opening.length)
  const text = itemText(first, lines.slice(start + 1), (line) => !line.startsWith(" "))
  return FINAL_STOP.test(text) ? text.replace(FINAL_STOP, "").split(SEPARATOR) : []
}

/** What is wrong with the way `SKILL.md` links a reference and lists its names. */
function listProblems(skill: string, file: string, names: string[]): string[] {
  const path = referencePath(file)
  if (!skill.includes(`(${path})`)) return [`${path}: not linked from ${SKILL_FILE}`]
  const listed = listedNames(skill, file)
  const differs = names.findIndex((name, index) => listed[index] !== name)
  if (names.length === 0 || (differs < 0 && listed.length === names.length)) return []
  const missing = names.filter((name) => !listed.includes(name))
  const extra = listed.filter((name) => !names.includes(name))
  const detail = [
    ...(missing.length > 0 ? [`missing: ${missing.join(", ")}`] : []),
    ...(extra.length > 0 ? [`extra: ${extra.join(", ")}`] : []),
  ]
  const order = `out of order at: ${names[differs] ?? listed[names.length]}`
  return [`${SKILL_FILE}: the list of names for ${path} differs (${detail.join("; ") || order})`]
}

/** The text of an entry's `Feel` item, without its final full stop. */
function feelOf({ lines }: Entry): string {
  const start = lines.findIndex((line) => LABEL.exec(line)?.[1] === FEEL)
  const first = (lines[start] ?? "").replace(LABEL, "")
  const text = itemText(first, lines.slice(start + 1), (line) => line.trim() === "" || LABEL.test(line))
  return text.replace(FINAL_STOP, "")
}

/** What is wrong inside one entry, given the skill's words of feel and the names of its entries. */
function entryProblems(entry: Entry, words: string[], names: Set<string>): string[] {
  const problems: string[] = []
  const alias = ENTRY_HEAD.exec(entry.lines[0] ?? "")?.[1]
  if (alias === undefined) problems.push("does not open with a name and an alias in full-width parentheses")
  else if (!JAPANESE.test(alias)) problems.push("has an alias with no Japanese")

  const labels = entry.lines.flatMap((line) => LABEL.exec(line)?.[1] ?? []).join(SEPARATOR)
  if (labels !== LABELS) problems.push(`has the labels "${labels}" instead of "${LABELS}"`)

  if (labels.includes(FEEL) && words.length > 0) {
    const feel = feelOf(entry)
    if (feel !== BY_VALUES && !feel.split(SEPARATOR).every((word) => words.includes(word))) {
      problems.push(`has a Feel outside the table: ${feel}`)
    }
  }

  const text = entry.lines.join("\n")
  for (const [, bold = ""] of [...text.matchAll(BOLD)].slice(1)) {
    const name = flatten(bold)
    if (!names.has(name)) problems.push(`names in bold what is no entry: ${name}`)
  }
  for (const [measure] of flatten(text).matchAll(MEASURE)) problems.push(`holds a measure with its unit: ${measure}`)
  return problems.map((problem) => `${entry.entry}: ${problem}`)
}

/** The fenced blocks and code spans of a reference. */
function codeProblems(blocks: Block[]): string[] {
  const problems: string[] = []
  let fenced = false
  for (const { entry, lines } of blocks) {
    const where = entry === undefined ? "" : `${entry}: `
    for (const line of lines) {
      if (FENCE.test(line)) {
        if (!fenced) problems.push(`${where}holds a fenced code block`)
        fenced = !fenced
      } else if (!fenced && line.includes(CODE_MARK)) {
        problems.push(`${where}holds a code span: ${line.trim()}`)
      }
    }
  }
  return problems
}

/**
 * Holds the vocabulary skill in `skillDir` to its format and gives one string
 * per problem, each starting with the file it is about; none when it holds.
 */
export function vocabularyProblems(skillDir: string): string[] {
  const problems: string[] = []
  const skillPath = join(skillDir, SKILL_FILE)
  const skill = existsSync(skillPath) ? readFileSync(skillPath, "utf8") : undefined
  if (skill === undefined) problems.push(`${SKILL_FILE}: missing`)
  const words = feelWords(skill ?? "")
  if (skill !== undefined && words.length === 0) problems.push(`${SKILL_FILE}: no table of feel`)

  const folder = join(skillDir, REFERENCES)
  if (!existsSync(folder)) return [...problems, `${REFERENCES}: the folder is missing`]
  const references = readdirSync(folder)
    .filter((file) => file.endsWith(".md"))
    .sort()
    .map((file) => {
      const blocks = blocksOf(readFileSync(join(folder, file), "utf8"))
      const entries = blocks.filter((block): block is Entry => block.entry !== undefined)
      return { file, blocks, entries }
    })
  const names = new Set(references.flatMap(({ entries }) => entries.map(({ entry }) => entry)))

  const files = references.map(({ file }) => file)
  for (const [, file = ""] of (skill ?? "").matchAll(LISTED_FILE)) {
    if (!files.includes(file))
      problems.push(`${SKILL_FILE}: lists names for ${referencePath(file)}, which is not there`)
  }

  const seen = new Set<string>()
  for (const { file, blocks, entries } of references) {
    const path = referencePath(file)
    if (skill !== undefined) {
      problems.push(
        ...listProblems(
          skill,
          file,
          entries.map(({ entry }) => entry),
        ),
      )
    }
    if (entries.length === 0) problems.push(`${path}: holds no entry`)
    for (const entry of entries) {
      const key = entry.entry.toLowerCase()
      if (seen.has(key)) problems.push(`${path}: ${entry.entry}: the name stands more than once`)
      seen.add(key)
      problems.push(...entryProblems(entry, words, names).map((problem) => `${path}: ${problem}`))
    }
    problems.push(...codeProblems(blocks).map((problem) => `${path}: ${problem}`))
  }
  return problems
}
