import type { ProgramName } from "./names"

/** The programs that list what their build holds. */
export type ListedProgram = Extract<ProgramName, "ffmpeg" | "ffprobe">

/**
 * What a tool can need of a build of ffmpeg or ffprobe, each a list of names; a protocol is needed in one
 * direction. `decodedCodecs` are codecs the build must decode, by the name a header gives a codec, and `options`
 * are options the program must take, by their name without the dash.
 *
 * A name may give alternatives, with `|` between them (`fps_mode|vsync`): the build holds it when it holds one of
 * them. Versions rename an option, and a tool that takes either name needs one of the two.
 */
export const NEED_KINDS = [
  "inputProtocols",
  "outputProtocols",
  "demuxers",
  "muxers",
  "decoders",
  "encoders",
  "filters",
  "decodedCodecs",
  "options",
] as const

export type NeedKind = (typeof NEED_KINDS)[number]

/** How one item of each kind is named when a build lacks it: `encoder libwebp`. */
export const NEED_WORDS: Readonly<Record<NeedKind, string>> = {
  inputProtocols: "input protocol",
  outputProtocols: "output protocol",
  demuxers: "demuxer",
  muxers: "muxer",
  decoders: "decoder",
  encoders: "encoder",
  filters: "filter",
  decodedCodecs: "decoder for codec",
  options: "option",
}

/**
 * What a tool needs before it runs a program: the program itself, and of a build of ffmpeg or ffprobe the items
 * it names. Two builds of one version differ in them, so a need names each item and never a version.
 */
export type Need =
  | { program: Exclude<ProgramName, ListedProgram> }
  | ({ program: ListedProgram } & { readonly [Kind in NeedKind]?: readonly string[] })

/** What stands between the alternatives of one name. */
export const ALTERNATIVE = "|"

/** One name of a need as a sentence says it: its alternatives with `or` between them. */
export function sayName(name: string): string {
  return name.split(ALTERNATIVE).join(" or ")
}

/** The names of one kind a need holds; none for a program that lists nothing. */
export function needed(need: Need, kind: NeedKind): readonly string[] {
  return need.program === "rsvg-convert" ? [] : (need[kind] ?? [])
}
