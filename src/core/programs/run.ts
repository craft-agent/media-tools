import type { FileHandle } from "node:fs/promises"
import { ToolError } from "../errors"
import { abortError, type ByteSink, type ExecResult } from "../exec"
import type { JudgedFile } from "../judged"
import { run } from "../runner"
import type { NotReady, Programs, ProgramUse } from "./call"
import { toldName } from "./find"
import { START_DIRECTORY } from "./names"
import type { ListedProgram, Need } from "./needs"

/** The most threads a program gives each of decoding, filtering and encoding; see "The media programs". */
export const THREADS = 4

/** The descriptor a program is handed its first file as; the next file is the next descriptor. */
const FIRST_DESCRIPTOR = 3

/**
 * What every run of ffprobe and of ffmpeg starts with. ffprobe: no banner, and errors alone on its error output.
 * ffmpeg: also no reading of standard input, and the bound on the threads of a filter graph. The threads of a
 * decoder belong to its input and are bounded with it; those of an encoder are an option of its output.
 */
const START: Readonly<Record<ListedProgram, readonly string[]>> = {
  ffprobe: ["-hide_banner", "-loglevel", "error"],
  ffmpeg: [
    "-nostdin",
    "-hide_banner",
    "-loglevel",
    "error",
    "-filter_threads",
    String(THREADS),
    "-filter_complex_threads",
    String(THREADS),
  ],
}

/**
 * The demuxers a tool may name, one for each kind of file the tools admit ("Files" in the conventions), and a
 * second for a PNG: `png_pipe` gives the still picture of an animated one alone, and `apng` reads its frames.
 * Each reads the one file it is handed. A demuxer that reads a list of files, or a pattern of names, would open
 * others, and is none of these: the one protocol an input may be opened by keeps a program to local files, not to
 * this file.
 */
export const DEMUXERS = [
  "wav",
  "flac",
  "mp3",
  "aac",
  "ogg",
  "mov",
  "matroska",
  "png_pipe",
  "apng",
  "jpeg_pipe",
  "gif",
  "webp_pipe",
  "ico",
] as const

export type Demuxer = (typeof DEMUXERS)[number]

/**
 * What a demuxer is told beside its name, so that a file it reads leads to no other: a QuickTime file can name
 * tracks kept in other files, which the demuxer leaves alone unless asked, and here is told to.
 */
const DEMUXER_OPTIONS: Readonly<Partial<Record<Demuxer, readonly string[]>>> = {
  mov: ["-enable_drefs", "0", "-use_absolute_path", "0"],
}

/** The one protocol an input of ffprobe or ffmpeg may be opened by: that of a local file. */
const INPUT_PROTOCOL = "file"

/** The name a program opens the file at `index` of its run by: the name of the descriptor it was handed it as. */
function descriptorPath(index: number): string {
  return `/dev/fd/${FIRST_DESCRIPTOR + index}`
}

/**
 * The arguments that make the file at `index` of a run an input of ffprobe or ffmpeg: the bound on the threads
 * that decode it, the one protocol it may be opened by, the demuxer the tool told from the file's bytes with what
 * that demuxer is told, and the descriptor the file is. The program then never guesses what the file is.
 */
function inputArguments(demuxer: Demuxer, index: number): string[] {
  return [
    "-threads",
    String(THREADS),
    "-protocol_whitelist",
    INPUT_PROTOCOL,
    ...(DEMUXER_OPTIONS[demuxer] ?? []),
    "-f",
    demuxer,
    "-i",
    descriptorPath(index),
  ]
}

/** A judged file that ffprobe or ffmpeg reads, with the demuxer the tool told from the file's bytes. */
export type InputFile = {
  file: JudgedFile
  demuxer: Demuxer
  /** The options of this input, such as where its reading starts; they are written before it. */
  options?: readonly string[]
}

/** What every run has. */
type RunBounds = {
  /** Takes what the program prints on standard output as bytes, within the sink's bound. */
  bytes?: ByteSink
  timeoutMs: number
  /** The directory the program is started in; the root when left out, never the working directory by default. */
  cwd?: string
  /**
   * Called once the program is about to be started: its build holds what the run needs, its files were opened
   * for it, and the call was not stopped meanwhile. What is thrown before the call says nothing of the program
   * on the file; after it, a program that could not be started is a failure of the runner's.
   */
  starting?: () => void
}

/**
 * One run of ffprobe or ffmpeg, as its parts: the run is put together from them here, so no tool writes the name
 * of a file or leaves out what holds a program to it. The arguments are what every run of the program starts
 * with, `options`, then each input with its own options and what makes it an input, then `rest`. Every judged file
 * the program reads is one of `inputs`, handed over as a descriptor, 3 and up, by an open of its own; its build is
 * asked for the protocol and the demuxers they need. No part is an argument of the call.
 */
export type ListedRun = RunBounds & {
  /** The program, and what the run needs of its build beside what its inputs do. */
  need: Extract<Need, { program: ListedProgram }>
  /** The options of the whole run, written before its inputs. */
  options?: readonly string[]
  inputs?: readonly InputFile[]
  /** What follows the inputs: what ffprobe is to show, or the outputs of ffmpeg with their options. */
  rest?: readonly string[]
}

/** One run of rsvg-convert, which draws the one judged file it is handed, as its descriptor 3, by its options. */
export type DrawRun = RunBounds & {
  need: Exclude<Need, { program: ListedProgram }>
  /** The program's options; the file follows them. */
  options?: readonly string[]
  file: JudgedFile
}

/** One run of a program. */
export type ProgramRun = ListedRun | DrawRun

/** A program that was run, with what it gave: a non-zero exit is the tool's to read. */
export type Ran = { ran: true; result: ExecResult; program: ProgramUse }

/** A program that was not run, and why. */
export type NotRan = { ran: false; why: NotReady }

/**
 * The arguments a tool gave, once they are found to name no file a program reads: that is the run's inputs to
 * do, with what holds the program to each. A tool that wrote one itself has a bug.
 */
function own(args: readonly string[] = []): readonly string[] {
  if (args.some((arg) => arg === "-i" || arg.includes("/dev/fd/"))) {
    throw new ToolError(
      "internal_error",
      "A run names the files a program reads as its inputs, never among its options.",
    )
  }
  return args
}

/** Whether a run is one of rsvg-convert: the program tells, whatever else the run holds. */
function draws(one: ProgramRun): one is DrawRun {
  return one.need.program === "rsvg-convert"
}

/** A run as what the runner takes: what is asked of the build, the judged files, and the arguments. */
type Laid = { need: Need; files: readonly JudgedFile[]; args: readonly string[] }

/**
 * What a run of ffprobe or of ffmpeg needs of the build: what the run names, and for one with inputs the protocol
 * an input is opened by and each demuxer an input names.
 */
export function needOf(need: ListedRun["need"], demuxers: readonly Demuxer[]): Need {
  if (demuxers.length === 0) return need
  return {
    ...need,
    inputProtocols: [...new Set([...(need.inputProtocols ?? []), INPUT_PROTOCOL])],
    demuxers: [...new Set([...(need.demuxers ?? []), ...demuxers])],
  }
}

/**
 * Lays a run out. For ffprobe and ffmpeg the need gains what the inputs need of the build, as {@link needOf} has
 * it, and the arguments come from the same inputs.
 */
function lay(one: ProgramRun): Laid {
  if (draws(one)) return { need: one.need, files: [one.file], args: [...own(one.options), descriptorPath(0)] }
  const inputs = [...(one.inputs ?? [])]
  const need = needOf(
    one.need,
    inputs.map(({ demuxer }) => demuxer),
  )
  const args = [
    ...START[one.need.program],
    ...own(one.options),
    ...inputs.flatMap(({ demuxer, options }, index) => [...own(options), ...inputArguments(demuxer, index)]),
    ...own(one.rest),
  ]
  return { need, files: inputs.map(({ file }) => file), args }
}

/**
 * Runs a program once it is known to be there and to hold what the run needs. Each file is opened again for this
 * run alone and closed after it. A program that is not ready is not run, and the answer says why; a program that
 * cannot be run after all, outlives its time or prints past a bound throws, as the runner has it.
 */
export async function runProgram(programs: Programs, one: ProgramRun): Promise<Ran | NotRan> {
  const { need, files, args } = lay(one)
  const ready = await programs.check(need)
  if (!ready.ready) return { ran: false, why: ready }
  const opens: FileHandle[] = []
  try {
    for (const file of files) opens.push(await file.reopen())
    const basics = await programs.basics()
    // A call that was stopped while its files were opened starts nothing; from here on nothing is waited for
    // before the program is started, so what is told as starting is.
    if (basics.signal?.aborted) throw abortError(basics.signal)
    one.starting?.()
    const result = await run([ready.program.file, ...args], {
      ...basics,
      cwd: one.cwd ?? START_DIRECTORY,
      timeoutMs: one.timeoutMs,
      name: ready.program.name,
      argv0: toldName(ready.program),
      files: opens.map((handle) => handle.fd),
      bytes: one.bytes,
    })
    return { ran: true, result, program: { name: ready.program.name, version: ready.version } }
  } finally {
    await Promise.all(opens.map((handle) => handle.close().catch(() => undefined)))
  }
}
