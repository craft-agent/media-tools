import type { Programs } from "./call"
import type { FoundProgram, MissingProgram, Unsearched } from "./find"
import type { ProgramName } from "./names"
import type { Need } from "./needs"
import { notRunOf } from "./not-run"
import { DEMUXERS } from "./run"

/**
 * What the tools need of each program's build, whichever tool it is: to read each kind of file the tools admit as
 * a local file, and of ffmpeg to give what it decodes on its standard output. A tool that needs more of a build
 * says so in its own run; a change that adds such a tool adds the need here, so that a person is told of it
 * before a call is.
 */
export const NEEDS: readonly Need[] = [
  { program: "ffprobe", inputProtocols: ["file"], demuxers: DEMUXERS },
  { program: "ffmpeg", inputProtocols: ["file"], outputProtocols: ["pipe"], demuxers: DEMUXERS },
  { program: "rsvg-convert" },
]

/** What a person is told of one program. */
export type ProgramReport = {
  name: ProgramName
  /** Where it was found and the file that is started; absent when it was not found. */
  found?: Pick<FoundProgram, "path" | "file" | "from">
  /** Where it was looked for, when it was not found: at the path its setting names, or in the directories of `PATH`. */
  missing?: MissingProgram["missing"]
  /** Its version, when it said one. */
  version?: string
  /** What its build lacks of what the tools need, each as its kind and its name. */
  lacks: string[]
  /** What is wrong, as a sentence, when something is: it is missing, does not answer, or its build lacks something. */
  trouble?: string
}

/**
 * What a person is told of the programs: each one, the entries of `PATH` that were not searched, and whether every
 * program is there with a build that lacks nothing.
 */
export type ProgramsReport = { programs: ProgramReport[]; unsearched: readonly Unsearched[]; ok: boolean }

/**
 * Looks each program up and asks its build what `needs` names of it, as a call does, and says what was found.
 * Nothing but a program's own version and listing commands is run.
 */
export async function reportPrograms(programs: Programs, needs: readonly Need[] = NEEDS): Promise<ProgramsReport> {
  const reports: ProgramReport[] = []
  for (const need of needs) {
    const found = await programs.find(need.program)
    const ready = await programs.check(need)
    const lacks = !ready.ready && ready.reason === "build_lacks" ? [...ready.lacks] : []
    // A program that said its version and then no list is one whose version is still worth telling.
    const version = programs.used().find((used) => used.name === need.program)?.version
    reports.push({
      name: need.program,
      ...("missing" in found
        ? { missing: found.missing }
        : { found: { path: found.path, file: found.file, from: found.from } }),
      ...(version === undefined ? {} : { version }),
      lacks,
      ...(ready.ready ? {} : { trouble: notRunOf(ready).detail }),
    })
  }
  const { unsearched } = await programs.search()
  return { programs: reports, unsearched, ok: reports.every((report) => report.trouble === undefined) }
}
