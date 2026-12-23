import { isVersion } from "../version"
import type { ProgramName } from "./names"

/**
 * What a build prints when it is asked for its version or for one of its lists, read into names. The layout of the
 * lists is not documented and has changed between FFmpeg 4.4 and 8.1, so each reader takes no more from a line
 * than every one of those builds gives: see the fixtures beside the tests.
 *
 * A reader gives nothing for a text that is no such list, told by the one mark every build prints with it. A
 * program that printed something else did not answer, which is not the same as a build whose list is empty.
 */

/**
 * The lists a build of ffmpeg or ffprobe is asked for. `-<list>` prints each but the options, which the long help
 * prints.
 */
export const LISTS = [
  "protocols",
  "demuxers",
  "muxers",
  "decoders",
  "encoders",
  "filters",
  "codecs",
  "options",
] as const

export type ListName = (typeof LISTS)[number]

/** The protocols a build can open for an input and for an output. */
export type Protocols = { input: ReadonlySet<string>; output: ReadonlySet<string> }

function linesOf(text: string): string[] {
  return text.split(/\r?\n/)
}

/**
 * The version on the first line of `<program> -version`, as the text the build gives: a release number, a
 * distribution's string (`7.1.6-0+deb13u1`) or what a build from source was described as. It is a name for the
 * build, never something to compare. Undefined when the line does not start as the program's version line does,
 * or when the word after it is no version: one that holds a `/` or a `\`, or is longer than a version is. A
 * result and a record then carry a version as the build's own word.
 */
export function parseVersion(program: ProgramName, text: string): string | undefined {
  const [first = ""] = linesOf(text)
  const prefix = `${program} version `
  if (!first.startsWith(prefix)) return undefined
  const [version = ""] = first.slice(prefix.length).split(/\s+/)
  return isVersion(version) ? version : undefined
}

/**
 * The protocols of `-protocols`: the indented names under `Input:` and under `Output:`. Undefined when the text
 * has not both headings.
 */
export function parseProtocols(text: string): Protocols | undefined {
  let input: Set<string> | undefined
  let output: Set<string> | undefined
  let section: Set<string> | undefined
  for (const line of linesOf(text)) {
    const name = line.trim()
    if (name === "Input:") section = input ??= new Set()
    else if (name === "Output:") section = output ??= new Set()
    else if (section !== undefined && name !== "" && /^\s/.test(line)) section.add(name)
  }
  return input !== undefined && output !== undefined ? { input, output } : undefined
}

/**
 * The names on a list of formats or of codecs (`-demuxers`, `-muxers`, `-decoders`, `-encoders`). An entry is a
 * column of flags, then its name. The flags may hold spaces and their number differs between builds, and the rule
 * of dashes above the entries is as wide as they are, so the rule says where a name begins. One entry can name
 * several formats, separated by commas (`mov,mp4,m4a`). Undefined when the text has no such rule.
 */
export function parseFlagged(text: string): Set<string> | undefined {
  const names = new Set<string>()
  let nameColumn: number | undefined
  for (const line of linesOf(text)) {
    if (nameColumn === undefined) {
      const rule = /^(\s*)(-+)\s*$/.exec(line)
      if (rule) nameColumn = rule[1]!.length + rule[2]!.length
      continue
    }
    const [entry = ""] = line.slice(nameColumn).trim().split(/\s+/)
    for (const name of entry.split(",")) {
      if (name !== "") names.add(name)
    }
  }
  return nameColumn === undefined ? undefined : names
}

/** The line every build heads its list of filters with. */
const FILTERS_HEADING = "Filters:"

/** What a filter takes and gives, as a list prints it: `A->V`, `N->A`, `|->V` for a source. */
const FILTER_SHAPE = /^[AVN|]+->[AVN|]+$/

/**
 * The names on `-filters`. An entry is its flags, its name, and what it takes and gives; the flags hold no space,
 * and their number and the lines above the entries differ between builds, so an entry is told by its third word.
 * Undefined when the text has not the list's heading.
 */
export function parseFilters(text: string): Set<string> | undefined {
  const names = new Set<string>()
  let headed = false
  for (const line of linesOf(text)) {
    if (line.trim() === FILTERS_HEADING) headed = true
    const [, name, shape] = line.trim().split(/\s+/)
    if (name !== undefined && shape !== undefined && FILTER_SHAPE.test(shape)) names.add(name)
  }
  return headed ? names : undefined
}

/** The flag a list of codecs marks the ones a build decodes with: the first of an entry's flags. */
const DECODES = "D"

/** The line a list of codecs starts with. */
const CODECS_HEADING = "Codecs:"

/**
 * The codecs a build decodes, from `-codecs`. An entry is six flags and the codec's name, and its first flag says
 * whether the build decodes the codec. The name is the codec's own, as a header names it: the decoders of a codec
 * go by names of their own, and `amr_nb` is decoded by `amrnb`. Undefined when the text is no list of codecs,
 * told by its heading and the rule above its entries: the list of the encoders has such a rule too, and its first
 * flag says something else.
 */
export function parseDecoded(text: string): Set<string> | undefined {
  const names = new Set<string>()
  let nameColumn: number | undefined
  let headed = false
  for (const line of linesOf(text)) {
    if (!headed) {
      if (line.trim() !== "" && line.trim() !== CODECS_HEADING) return undefined
      headed = line.trim() === CODECS_HEADING
      continue
    }
    if (nameColumn === undefined) {
      const rule = /^(\s*)(-+)\s*$/.exec(line)
      if (rule) nameColumn = rule[1]!.length + rule[2]!.length
      continue
    }
    const [name = ""] = line.slice(nameColumn).trim().split(/\s+/)
    if (name !== "" && line.slice(0, nameColumn).trim().startsWith(DECODES)) names.add(name)
  }
  return nameColumn === undefined ? undefined : names
}

/**
 * The options a program takes, from its long help: a line that starts with a dash names one, up to the space or
 * the bracket after it (`-fps_mode[:<stream_spec>]`), and a name that anything else follows is none. A build is asked for an option whose name has changed
 * between builds, so that the one it has is the one it is told. Undefined when the text is not the program's
 * help, told by its line of usage with options under it: a program that prints its usage alone, as one does for a
 * question it does not know, gave no help.
 */
export function parseOptions(program: ProgramName, text: string): Set<string> | undefined {
  const names = new Set<string>()
  let help = false
  for (const line of linesOf(text)) {
    if (line.startsWith(`usage: ${program} `)) help = true
    const option = help ? /^-([A-Za-z0-9_]+)(?=[\s[]|$)/.exec(line) : null
    if (option) names.add(option[1]!)
  }
  return help && names.size > 0 ? names : undefined
}
