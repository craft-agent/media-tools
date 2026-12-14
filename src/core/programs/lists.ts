import type { ProgramName } from "./names"

/**
 * What a build prints when it is asked for its version or for one of its lists, read into names. The layout of the
 * lists is not documented and has changed between FFmpeg 4.4 and 8.1, so each reader takes no more from a line
 * than every one of those builds gives: see the fixtures beside the tests.
 *
 * A reader gives nothing for a text that is no such list, told by the one mark every build prints with it. A
 * program that printed something else did not answer, which is not the same as a build whose list is empty.
 */

/** The lists a build of ffmpeg or ffprobe is asked for; `-<list>` prints each. */
export const LISTS = ["protocols", "demuxers", "muxers", "decoders", "encoders", "filters"] as const

export type ListName = (typeof LISTS)[number]

/** The protocols a build can open for an input and for an output. */
export type Protocols = { input: ReadonlySet<string>; output: ReadonlySet<string> }

function linesOf(text: string): string[] {
  return text.split(/\r?\n/)
}

/**
 * The version on the first line of `<program> -version`, as the text the build gives: a release number, a
 * distribution's string (`7.1.6-0+deb13u1`) or what a build from source was described as. It is a name for the
 * build, never something to compare. Undefined when the line does not start as the program's version line does.
 */
export function parseVersion(program: ProgramName, text: string): string | undefined {
  const [first = ""] = linesOf(text)
  const prefix = `${program} version `
  if (!first.startsWith(prefix)) return undefined
  const [version] = first.slice(prefix.length).split(/\s+/)
  return version === "" ? undefined : version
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
