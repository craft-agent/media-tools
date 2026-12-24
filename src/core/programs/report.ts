import type { Programs } from "./call"
import type { FoundProgram, MissingProgram, Unsearched } from "./find"
import type { ProgramName } from "./names"
import { ALTERNATIVE, NEED_KINDS, needed, type Need } from "./needs"
import { notRunOf } from "./not-run"
import { DEMUXERS } from "./run"

/**
 * The names of the option that turns the frame sync off, the newer first: FFmpeg 4.4 has the older alone, and
 * 9.1 the newer alone.
 */
export const SYNC_OPTIONS = ["fps_mode", "vsync"] as const

/**
 * What a decode needs of a build of ffmpeg beside its inputs: to write one line for each frame it decodes, of
 * raw pictures and of samples of 16 bits, with each picture as it is stored, each timestamp as the file gives
 * it, each stream in a time base the tool names, and the frame sync off, by either name of that option.
 */
export const DECODE_NEED = {
  program: "ffmpeg",
  outputProtocols: ["pipe"],
  muxers: ["framecrc"],
  encoders: ["rawvideo", "pcm_s16le"],
  options: ["copyts", "autorotate", "enc_time_base", SYNC_OPTIONS.join(ALTERNATIVE)],
} as const satisfies Need

/**
 * What reading the first frame of a picture needs of a build of ffmpeg beside its input: to write the frame raw
 * on its standard output, as it is stored, and to put in no conversion of its own, so that the bytes it writes
 * are the decoder's.
 */
export const FRAME_NEED = {
  program: "ffmpeg",
  outputProtocols: ["pipe"],
  muxers: ["rawvideo"],
  encoders: ["rawvideo"],
  options: ["autorotate", "auto_conversion_filters"],
} as const satisfies Need

/**
 * What writing a WebP needs of a build of ffmpeg beside its input: to decode the PNG it is handed, to bring its
 * layout to the encoder's, to encode by libwebp with nothing of the run in the file, and to write the WebP on its
 * standard output.
 */
export const WEBP_NEED = {
  program: "ffmpeg",
  outputProtocols: ["pipe"],
  muxers: ["webp"],
  encoders: ["libwebp"],
  filters: ["scale"],
  decodedCodecs: ["png"],
  options: ["bitexact"],
} as const satisfies Need

/** What writing a JPEG needs of a build of ffmpeg beside its input: as {@link WEBP_NEED}, by its own encoder. */
export const JPEG_NEED = {
  program: "ffmpeg",
  outputProtocols: ["pipe"],
  muxers: ["mjpeg"],
  encoders: ["mjpeg"],
  filters: ["scale"],
  decodedCodecs: ["png"],
  options: ["bitexact"],
} as const satisfies Need

/**
 * The codec ffprobe names the first frame of each kind of picture by, where the file holds what its kind usually
 * does. A build must decode it to give the frame.
 */
export const FRAME_CODECS = { jpeg: "mjpeg", gif: "gif", webp: "webp" } as const

/**
 * What a read of a sound's samples needs of a build of ffmpeg beside its input and the decoder of the stream: to
 * write on its standard output a stream whose header says the rate and the channels of what follows, to encode
 * what follows as 64-bit floats, to put in the filter that brings a decoder's own sample format to that one, and
 * the option that keeps the file's names out of the header.
 */
export const SAMPLES_NEED = {
  program: "ffmpeg",
  outputProtocols: ["pipe"],
  muxers: ["au"],
  encoders: ["pcm_f64be"],
  filters: ["aresample"],
  options: ["map_metadata"],
} as const satisfies Need

/**
 * What one kind of call alone needs of a build, and not every build has. A person is told where a build lacks it,
 * with what the build then does not do, and it counts as no lack: such a build runs every other call.
 */
export const NEEDS_OF_SOME: readonly { need: Need; without: string }[] = [
  {
    need: { program: "ffmpeg", encoders: WEBP_NEED.encoders },
    without: "It writes no WebP",
  },
]

/** The names of {@link NEEDS_OF_SOME}, which {@link NEEDS} leaves out. */
const NOT_OF_EVERY_BUILD: readonly string[] = NEEDS_OF_SOME.flatMap(({ need }) =>
  NEED_KINDS.flatMap((kind) => needed(need, kind)),
)

/**
 * What a decode, a read of samples, a read of a picture's frame and the write of each format need of one kind, each
 * name once, in that order.
 */
function ofAll(kind: "outputProtocols" | "muxers" | "encoders" | "options"): string[] {
  const needs = [DECODE_NEED, SAMPLES_NEED, FRAME_NEED, WEBP_NEED, JPEG_NEED]
  return [...new Set<string>(needs.flatMap((need) => need[kind]))].filter((name) => !NOT_OF_EVERY_BUILD.includes(name))
}

/**
 * What the tools need of each program's build, whichever tool it is: to read each kind of file the tools admit as
 * a local file, and of ffmpeg to give what it decodes, a picture's frame too, on its standard output, to decode
 * the frame of each kind of picture, and to write a WebP and a JPEG from a PNG. The encoder of a WebP is left out,
 * since not every build has it: a person is told where a build lacks it (see {@link NEEDS_OF_SOME}), and a call
 * asks for it when it writes a WebP. Which other codecs a build decodes is asked in the run that reads a file, for
 * the streams that file holds. A tool that needs more of a build says so in its own run; a change that adds such a
 * tool adds the need here, so that a person is told of it before a call is.
 */
export const NEEDS: readonly Need[] = [
  { program: "ffprobe", inputProtocols: ["file"], demuxers: DEMUXERS },
  {
    program: "ffmpeg",
    inputProtocols: ["file"],
    outputProtocols: ofAll("outputProtocols"),
    demuxers: DEMUXERS,
    muxers: ofAll("muxers"),
    encoders: ofAll("encoders"),
    filters: [...new Set([...SAMPLES_NEED.filters, ...WEBP_NEED.filters, ...JPEG_NEED.filters])],
    decodedCodecs: [
      ...new Set<string>([...Object.values(FRAME_CODECS), ...WEBP_NEED.decodedCodecs, ...JPEG_NEED.decodedCodecs]),
    ],
    options: ofAll("options"),
  },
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
  /** What its build lacks of {@link NEEDS_OF_SOME}, with what it then does not do; none of this counts as a lack. */
  lacksOfSome: { lacks: string[]; without: string }[]
  /** What is wrong, as a sentence, when something is: it is missing, does not answer, or its build lacks something. */
  trouble?: string
}

/**
 * What a person is told of the programs: each one, the entries of `PATH` that were not searched, and whether every
 * program is there with a build that lacks nothing every call needs.
 */
export type ProgramsReport = { programs: ProgramReport[]; unsearched: readonly Unsearched[]; ok: boolean }

/**
 * Looks each program up and asks its build what `needs` and `some` name of it, as a call does, and says what was
 * found. Nothing but a program's own version and listing commands is run.
 */
export async function reportPrograms(
  programs: Programs,
  needs: readonly Need[] = NEEDS,
  some: typeof NEEDS_OF_SOME = NEEDS_OF_SOME,
): Promise<ProgramsReport> {
  const reports: ProgramReport[] = []
  for (const need of needs) {
    const found = await programs.find(need.program)
    const ready = await programs.check(need)
    const lacks = !ready.ready && ready.reason === "build_lacks" ? [...ready.lacks] : []
    // A program that is missing or did not answer is told as that, and is asked nothing further.
    const answers = ready.ready || ready.reason !== "program_missing"
    const lacksOfSome: ProgramReport["lacksOfSome"] = []
    for (const { need: more, without } of answers ? some : []) {
      if (more.program !== need.program) continue
      const answer = await programs.check(more)
      if (!answer.ready && answer.reason === "build_lacks") lacksOfSome.push({ lacks: [...answer.lacks], without })
    }
    // A program that said its version and then no list is one whose version is still worth telling.
    const version = programs.used().find((used) => used.name === need.program)?.version
    reports.push({
      name: need.program,
      ...("missing" in found
        ? { missing: found.missing }
        : { found: { path: found.path, file: found.file, from: found.from } }),
      ...(version === undefined ? {} : { version }),
      lacks,
      lacksOfSome,
      ...(ready.ready ? {} : { trouble: notRunOf(ready).detail }),
    })
  }
  const { unsearched } = await programs.search()
  return { programs: reports, unsearched, ok: reports.every((report) => report.trouble === undefined) }
}
