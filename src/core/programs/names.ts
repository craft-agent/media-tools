/** The programs the tools run, a closed list: see "The media programs" in `docs/conventions.md`. */
export const PROGRAMS = ["ffprobe", "ffmpeg", "rsvg-convert"] as const

export type ProgramName = (typeof PROGRAMS)[number]

/** The setting that names each program's absolute path. */
export const PROGRAM_SETTINGS: Readonly<Record<ProgramName, string>> = {
  ffprobe: "ffprobe_path",
  ffmpeg: "ffmpeg_path",
  "rsvg-convert": "rsvg_convert_path",
}

/**
 * The directory a program is started in unless a tool names another: the root, which holds nothing of a call. A
 * program is never started in the working directory, where a relative name it used would be read against the tree
 * the call works on.
 */
export const START_DIRECTORY = "/"
