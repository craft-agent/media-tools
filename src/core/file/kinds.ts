import type { Demuxer } from "../programs/run"

/**
 * The kinds of file the tools admit, each by the word a result names it by: a closed list of containers and
 * framings, which names no codec. "Files" in `docs/conventions.md` says what tells each.
 */
export const KINDS = [
  "png",
  "jpeg",
  "gif",
  "webp",
  "ico",
  "svg",
  "wav",
  "flac",
  "mp3",
  "adts",
  "ogg",
  "mp4",
  "quicktime",
  "matroska",
  "webm",
] as const

export type Kind = (typeof KINDS)[number]

/** How each kind is named to a person. */
export const KIND_NAMES: Readonly<Record<Kind, string>> = {
  png: "PNG",
  jpeg: "JPEG",
  gif: "GIF",
  webp: "WebP",
  ico: "ICO",
  svg: "SVG",
  wav: "WAV",
  flac: "FLAC",
  mp3: "MP3",
  adts: "AAC in ADTS",
  ogg: "Ogg",
  mp4: "MP4",
  quicktime: "QuickTime",
  matroska: "Matroska",
  webm: "WebM",
}

/** The kinds that are pictures: the package reads what their headers say itself, with no program. */
export const PICTURE_KINDS = ["png", "jpeg", "gif", "webp", "ico", "svg"] as const satisfies readonly Kind[]

export type PictureKind = (typeof PICTURE_KINDS)[number]

/** Whether a kind is a picture. */
export function isPicture(kind: Kind): kind is PictureKind {
  return (PICTURE_KINDS as readonly Kind[]).includes(kind)
}

/** A kind that ffprobe and ffmpeg read. An SVG is none: it is drawn, and has no demuxer. */
export type DemuxedKind = Exclude<Kind, "svg">

/**
 * The demuxer ffprobe and ffmpeg are told for a file of each kind, so that neither guesses what the file is. MP4
 * and QuickTime share one, as Matroska and WebM do.
 */
export const DEMUXER_OF: Readonly<Record<DemuxedKind, Demuxer>> = {
  png: "png_pipe",
  jpeg: "jpeg_pipe",
  gif: "gif",
  webp: "webp_pipe",
  ico: "ico",
  wav: "wav",
  flac: "flac",
  mp3: "mp3",
  adts: "aac",
  ogg: "ogg",
  mp4: "mov",
  quicktime: "mov",
  matroska: "matroska",
  webm: "matroska",
}

/**
 * The demuxer that reads the frames of an animated PNG. The one of its kind gives the still picture alone, and
 * this one reads no PNG that holds no animation, so a decode picks between the two by what the file's header
 * says.
 */
export const ANIMATED_PNG_DEMUXER = "apng" satisfies Demuxer

/** The kinds as a sentence lists them: `PNG, JPEG or GIF`. */
export function listKinds(kinds: readonly Kind[], last: "or" | "and"): string {
  const names = kinds.map((kind) => KIND_NAMES[kind])
  if (names.length < 2) return names.join("")
  return `${names.slice(0, -1).join(", ")} ${last} ${names[names.length - 1]}`
}
