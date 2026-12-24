// The checks of the audio read against the real ffprobe and ffmpeg, for `check-programs.mjs`: it hands over the
// functions the tools call, bundled from the sources, and its own ways of checking and of calling a tool through
// the built command line.
import { copyFileSync, mkdirSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"

const AUDIO_READ = "media_audio_read"
const MEASURE = "measure"
/** Where the fixtures of the audio read, of the samples and of the file read lie in the package. */
const AUDIO_FIXTURES = ["src", "core", "audio", "fixtures"]
const SAMPLES_FIXTURES = ["src", "core", "samples", "fixtures"]
const FILE_FIXTURES = ["src", "core", "file", "fixtures"]
/** The folder of the audio fixtures that keeps the calls on them, each with the result it must give. */
const KEPT = "expected"
const KEPT_ENDING = ".json"
const WAV_ENDING = ".wav"
/** The parts of a result that the samples give: two readings of the same samples give them alike. */
const MEASURES = [
  "samples",
  "peak",
  "true_peak",
  "rms",
  "loudness",
  "loudness_range",
  "channels",
  "full_scale",
  "silence",
  "not_run",
]
/** The bytes of a sample as ffmpeg is asked to give it: a 64-bit float, which holds every sample of a WAV exactly. */
const FLOAT_BYTES = 8
const LIMIT_MS = 60_000
/** How many bytes a run may hand to its sink: more than the longest WAV fixture decodes to. */
const MAX_BYTES = 4_000_000
/**
 * Files of the file read's fixtures that hold the samples of a WAV among them in a coding that loses nothing, each
 * with where its sound stream is: alone, or beside a video stream.
 */
const SAME_AS = [
  { file: "tone.flac", wav: "tone.wav", index: 0 },
  { file: "tone-piped.mkv", wav: "tone.wav", index: 0 },
  { file: "clip.mov", wav: "tone.wav", index: 1 },
  { file: "clip.mkv", wav: "tone.wav", index: 1 },
  { file: "tone-24.flac", wav: "tone-24.wav", index: 0 },
]
/** Files whose sound is of a codec that loses information, each alone or beside a video stream. */
const LOSSY = ["tone.mp3", "tone.aac", "tone.ogg", "sound.m4a", "clip.mp4", "clip.webm"]
/** A file of two sound streams, with where they are, and a file of none. */
const TWO_SOUNDS = { file: "two-of-each.mp4", indexes: [2, 3], video: 0 }
const NO_SOUND = "silent.mp4"
/** A sound that needs a decoder, and one the package reads itself, for the check with no program to be found. */
const NEEDS_A_DECODER = "tone.flac"
const NEEDS_NONE = "tone.wav"
/** The program a read of a sound that needs a decoder asks for first: it names the streams before one is decoded. */
const ASKED_FIRST = "ffprobe"

/** The parts of a result that the samples give. */
function measuresOf(result) {
  return Object.fromEntries(MEASURES.map((name) => [name, result[name]]))
}

/** The WAV files of a folder, by name. */
function wavsIn(dir) {
  return readdirSync(dir)
    .filter((name) => name.endsWith(WAV_ENDING))
    .sort()
}

/**
 * Checks the audio read against the real programs. `root` is the package, `lib` the bundle of the functions the
 * tools call, `scratch` a directory that is removed afterwards, and the rest are the ways `check-programs.mjs`
 * has of checking and of calling a tool through the built command line.
 */
export async function checkAudio({ root, lib, scratch, check, subject, readThrough, heldOf, placesApart, someOf }) {
  // The fixtures of each folder are worked on in a directory of their own: two folders hold a `tone.wav`.
  const folder = (parts, name) => {
    const work = join(scratch, name)
    mkdirSync(work)
    return { from: join(root, ...parts), work, of: parts.at(-2) }
  }
  const audio = folder(AUDIO_FIXTURES, "audio")
  const samples = folder(SAMPLES_FIXTURES, "audio-samples")
  const files = folder(FILE_FIXTURES, "audio-files")
  /** Puts a fixture of a folder into the folder's working directory, and gives its path there. */
  const put = ({ from, work }, name) => {
    copyFileSync(join(from, name), join(work, name))
    return join(work, name)
  }
  /** What the read's command prints for a call on a file of a folder's working directory. */
  const measure = ({ work }, path, more = {}, env) =>
    readThrough(work, AUDIO_READ, { method: MEASURE, path, ...more }, env)
  /** The result of a call, which a refusal is none. */
  const resultOf = (printed) => {
    if (printed.result === undefined) throw new Error(`refused: ${JSON.stringify(printed.error)}`)
    return printed.result
  }

  // What the package reads itself needs no program: every kept call gives what is kept, on every system and
  // under every runtime.
  const kept = readdirSync(join(audio.from, KEPT)).filter((name) => name.endsWith(KEPT_ENDING))
  const called = new Set()
  for (const name of kept.sort()) {
    const checkName = `${AUDIO_READ} gives what is kept in ${name}`
    await subject(checkName, () => {
      const call = JSON.parse(readFileSync(join(audio.from, KEPT, name), "utf8"))
      called.add(call.arguments.path)
      const path = put(audio, call.arguments.path)
      const printed = readThrough(audio.work, AUDIO_READ, call.arguments)
      const differences = placesApart(heldOf(printed, path, []), call.result)
      check(checkName, differences.length === 0, someOf(differences))
    })
  }
  const bare = wavsIn(audio.from).filter((name) => !called.has(name))
  check(
    "every fixture of the audio read has a kept call",
    kept.length > 0 && bare.length === 0,
    `${kept.length} kept calls; none for [${bare.join(", ")}]`,
  )

  // The samples the package reads of a WAV are those ffmpeg decodes of it, one by one.
  const options = lib.parseNamedOptions([], process.env, Object.values(lib.PROGRAM_SETTINGS))
  const wavs = [samples, audio, files].flatMap((each) => wavsIn(each.from).map((name) => [each, name]))
  for (const [each, name] of wavs) {
    const checkName = `the samples the package reads of ${each.of}/${name} are those ffmpeg decodes of it`
    await subject(checkName, async () => {
      const ctx = { cwd: each.work, options, runtime: { cli: "check", env: process.env } }
      const programs = lib.createPrograms(ctx)
      const file = await lib.openJudged(put(each, name), ctx)
      try {
        const source = lib.sourceOf(file)
        const header = await lib.readWavHeader(source)
        if ("coding" in header) {
          // A WAV of another coding has no samples of the package's own to hold against a decoder's.
          console.log(`       not held: ${each.of}/${name} is no PCM WAV, and the package reads no samples of it`)
          return
        }
        const pieces = []
        await lib.readWavSamples(source, header, (piece) => void pieces.push(Float64Array.from(piece)))
        const own = pieces.flatMap((piece) => [...piece])
        const chunks = []
        const ran = await lib.runProgram(programs, {
          need: { program: "ffmpeg", outputProtocols: ["pipe"], muxers: ["f64le"], encoders: ["pcm_f64le"] },
          inputs: [{ file, demuxer: "wav" }],
          rest: ["-map", "0:a:0", "-threads", "4", "-c:a", "pcm_f64le", "-f", "f64le", "-"],
          bytes: { max: MAX_BYTES, take: (chunk) => void chunks.push(Buffer.from(chunk)) },
          timeoutMs: LIMIT_MS,
        })
        if (!ran.ran || ran.result.code !== 0) throw new Error(`ffmpeg did not decode it: ${JSON.stringify(ran)}`)
        const decoded = Buffer.concat(chunks)
        const asMany = decoded.length === own.length * FLOAT_BYTES
        const apart = asMany ? own.findIndex((sample, at) => decoded.readDoubleLE(at * FLOAT_BYTES) !== sample) : 0
        check(
          checkName,
          own.length > 0 && asMany && apart === -1,
          `the package reads ${own.length} samples and ffmpeg ${decoded.length / FLOAT_BYTES}; the first apart is at ${apart}`,
        )
      } finally {
        await file.close()
      }
    })
  }

  // A stream that loses nothing gives the numbers of the WAV it was made from, alone and beside a video stream.
  for (const { file, wav, index } of SAME_AS) {
    const checkName = `${AUDIO_READ} gives of ${file} the numbers of ${wav}`
    await subject(checkName, () => {
      put(files, wav)
      put(files, file)
      const decoded = resultOf(measure(files, file))
      const own = resultOf(measure(files, wav))
      const { stream } = decoded
      const read =
        stream?.decoded_by === "ffmpeg" && stream.lossy === false && stream.index === index
          ? []
          : [`stream is ${JSON.stringify(stream)}`]
      const differences = [...read, ...placesApart(measuresOf(decoded), measuresOf(own))]
      check(checkName, own.stream?.decoded_by === "package" && differences.length === 0, someOf(differences))
    })
  }

  // A stream whose codec loses information is measured, and the result says whose reading its samples are.
  for (const file of LOSSY) {
    const checkName = `${AUDIO_READ} measures ${file}, and says that its codec loses information`
    await subject(checkName, () => {
      put(files, file)
      const result = resultOf(measure(files, file))
      const measured =
        result.stream?.decoded_by === "ffmpeg" &&
        result.stream.lossy === true &&
        result.full_scale?.rule === "magnitude" &&
        result.samples?.decoded > 0 &&
        typeof result.peak?.level === "number" &&
        typeof result.loudness?.integrated === "number" &&
        result.failed.length === 0 &&
        result.programs.length === 2
      check(checkName, measured, JSON.stringify({ ...measuresOf(result), stream: result.stream }).slice(0, 600))
    })
  }

  await subject("a file of two sound streams", () => {
    const { file, indexes, video } = TWO_SOUNDS
    put(files, file)
    const none = measure(files, file).error
    check(
      "a file of two sound streams is refused where the call names none, with where they are",
      none?.code === "invalid_argument" && JSON.stringify(none.details?.streams) === JSON.stringify(indexes),
      JSON.stringify(none),
    )
    const each = indexes.map((stream) => resultOf(measure(files, file, { stream })).stream?.index)
    check("each of the two is measured by its place in the file", each.join() === indexes.join(), each.join())
    const other = measure(files, file, { stream: video }).error
    check("a video stream is no sound to measure", other?.code === "invalid_argument", JSON.stringify(other))
  })

  await subject("a file of no sound stream", () => {
    put(files, NO_SOUND)
    const refused = measure(files, NO_SOUND).error
    check(
      "a file that holds no sound stream is refused",
      refused?.code === "invalid_argument" && refused.message === "The file holds no sound stream.",
      JSON.stringify(refused),
    )
  })

  await subject("the audio read with no program to be found", () => {
    // A `PATH` that holds no program, and none of the settings that name one.
    const empty = join(scratch, "no-programs")
    mkdirSync(empty)
    const env = { PATH: empty }
    put(files, NEEDS_A_DECODER)
    const { result } = measure(files, NEEDS_A_DECODER, {}, env)
    const [entry] = result?.not_run ?? []
    // Both programs are missing here, and the entry names the one the read asks for first.
    const named = entry?.what === "samples" && entry.reason === "program_missing" && entry.program === ASKED_FIRST
    check(
      "a sound that needs a decoder is listed as not run, with the program that is missing",
      result?.stream === undefined && named,
      JSON.stringify(result?.not_run),
    )
    const name = `${NEEDS_NONE.slice(0, -WAV_ENDING.length)}${KEPT_ENDING}`
    const call = JSON.parse(readFileSync(join(audio.from, KEPT, name), "utf8"))
    const path = put(audio, NEEDS_NONE)
    const differences = placesApart(heldOf(measure(audio, NEEDS_NONE, {}, env), path, []), call.result)
    check("a PCM WAV is measured all the same, all of it", differences.length === 0, someOf(differences))
  })
}
