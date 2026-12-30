import { isAbsolute, sep } from "node:path"
import {
  createPrograms,
  isAbortError,
  isToolError,
  PROGRAM_SETTINGS,
  reportPrograms,
  ToolError,
  type ProgramReport,
  type ProgramsReport,
  type RunContext,
  type ToolOptions,
} from "../core"
import { PROJECT_PROFILE } from "../entry/profile"
import { createToolRuntime } from "../entry/runtime"
import { parseNamedOptions } from "../entry/settings"
import { visible } from "../entry/visible"
import { PROJECT } from "../project"
import type { CliIo } from "./cli"
import { CWD_FLAG, EXIT_FAILED, EXIT_OK, EXIT_USAGE, takeFlag } from "./command"

/** How the command is written, as the usage of the command line names it. */
export const PROGRAMS_USAGE = `programs [${CWD_FLAG} <dir>]`

/** What a build lacks, as a sentence of a program's line. */
const lacking = (lacks: readonly string[]) => `lacks ${lacks.join(", ")}.`

/**
 * The line of one program: its version and where it is, or what is wrong with it, then what its build does not do.
 * A path is shown with its hidden characters marked, so that no name ends the line or reads as another line.
 */
function programLine({ name, found, version, lacks, lacksOfSome, trouble }: ProgramReport): string {
  if (!found) return `${name}: not found. ${trouble}`
  const named = found.from === "setting" ? ` (the ${PROGRAM_SETTINGS[name]} setting)` : ""
  // A program found by a link is started as the file the link leads to.
  const file = found.file === found.path ? "" : ` -> ${visible(found.file)}`
  const where = `${visible(found.path)}${file}${named}`
  if (version === undefined) return `${name}: no answer, at ${where}. ${trouble}`
  const wrong = lacks.length > 0 ? `Its build ${lacking(lacks)}` : trouble
  const said = [
    ...(wrong === undefined ? [] : [wrong]),
    ...lacksOfSome.map((some) => `${some.without}: its build ${lacking(some.lacks)}`),
  ]
  return `${name}: ${version}, at ${where}${said.length === 0 ? "" : `. ${said.join(" ")}`}`
}

/**
 * What was found, as lines for a person: each program; the directories of `PATH` that were searched, when a
 * program was looked for there and not found; and the entries that were not searched. An entry is quoted, since
 * it may be empty or hold a space.
 */
export function programLines(report: ProgramsReport, searched: readonly string[]): string[] {
  const lines = report.programs.map(programLine)
  if (report.programs.some(({ missing }) => missing === "path")) {
    lines.push(
      `searched: ${searched.length === 0 ? "no directory of PATH" : searched.map((dir) => visible(dir)).join(", ")}`,
    )
  }
  if (report.unsearched.length > 0) {
    const entries = report.unsearched.map(({ listed }) => JSON.stringify(visible(listed))).join(", ")
    lines.push(`not searched, being relative or in the working directory: ${entries}`)
  }
  return lines
}

/**
 * The directory the command looks from: the one `--cwd` names, or the one the command was started in. A relative
 * name is read against the starting directory with its names left as they were written, for the system to follow:
 * `link/..` is the directory above what the link leads to, which working the names out here would lose. The
 * starting directory is asked for only when it is needed.
 */
function lookFrom(named: string | undefined, io: CliIo): string {
  if (named !== undefined && isAbsolute(named)) return named
  let started: string | undefined
  try {
    started = io.cwd?.()
  } catch {
    // A process whose directory was removed cannot name it.
  }
  if (started === undefined) {
    throw new ToolError(
      "not_found",
      `The directory the command was started in cannot be read. Name one with ${CWD_FLAG} <dir>.`,
    )
  }
  if (named === undefined) return started
  return `${started}${started.endsWith(sep) ? "" : sep}${named}`
}

/**
 * `programs`: says, for a person, what the package finds of the programs its tools run. It looks each one up as a
 * call in `--cwd <dir>` would (the directory the command was started in when left out), asks its build what the
 * tools need of it, and prints a line for each, on standard output. It takes the settings that name a program, as
 * flags or variables, and reads no other setting. It ends with `EXIT_OK` when every program is found, answers and
 * has a build that lacks nothing every call needs, with `EXIT_FAILED` otherwise, and with `EXIT_USAGE` and a line
 * on standard error for a mistake in the command line. It runs nothing but each program's own version and listing
 * commands, and installs nothing.
 */
export async function runProgramsCommand(argv: string[], io: CliIo): Promise<number> {
  const fail = (code: number, message: string) => {
    io.stderr(`${PROJECT.cli}: ${message}\n`)
    return code
  }
  let named: string | undefined
  let options: ToolOptions
  try {
    const { value, rest } = takeFlag(argv, CWD_FLAG)
    named = value
    options = parseNamedOptions(rest, io.env, Object.values(PROGRAM_SETTINGS), io.profile ?? PROJECT_PROFILE)
  } catch (error) {
    if (!isToolError(error)) throw error
    return fail(EXIT_USAGE, `${error.message} Use ${PROGRAMS_USAGE}.`)
  }
  try {
    const ctx: RunContext = { cwd: lookFrom(named, io), options, runtime: createToolRuntime(io), signal: io.signal }
    const programs = createPrograms(ctx)
    const report = await reportPrograms(programs)
    const { cwd, directories } = await programs.search()
    const lines = programLines(report, directories)
    if (cwd === undefined) {
      lines.push(`The working directory ${visible(ctx.cwd)} cannot be resolved, so nothing is searched.`)
    }
    io.stdout(`${lines.join("\n")}\n`)
    return report.ok ? EXIT_OK : EXIT_FAILED
  } catch (error) {
    if (isToolError(error)) return fail(EXIT_FAILED, error.message)
    if (isAbortError(error)) return fail(EXIT_FAILED, "The command was cancelled.")
    throw error
  }
}
