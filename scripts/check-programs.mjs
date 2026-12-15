// Checks the package against the real ffprobe, ffmpeg and rsvg-convert, which `pnpm test` never runs: what the
// `programs` command finds, and what the programs give when they are run on files the package judged. No tool runs
// a program yet, so the second part calls the functions the tools will call, from a bundle this script builds.
// The programs are those the package finds: on `PATH`, or where the variables of their settings name them.
//
// Usage: pnpm run build && node scripts/check-programs.mjs   (or: bun scripts/check-programs.mjs)
// Exit: 0 when every check passed, 1 when one failed, 2 when it could not run (no build, or a program not found).
import { build } from "esbuild"
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const ROOT = fileURLToPath(new URL("..", import.meta.url))
const CLI = join(ROOT, "dist", "cli.js")
const EXIT_FAILED = 1
const EXIT_NOT_RUN = 2
const PROGRAMS = ["ffprobe", "ffmpeg", "rsvg-convert"]
/** What the functions under check are bundled from. */
const ENTRY = `
export { openJudged } from "./src/core/judged"
export { createPrograms } from "./src/core/programs/call"
export { PROGRAM_SETTINGS } from "./src/core/programs/names"
export { runProgram } from "./src/core/programs/run"
export { parseNamedOptions } from "./src/entry/settings"
`
/** The sound the checks read: one second on one channel, 44,100 samples of 16 bits. */
const RATE = 44_100
/** The bytes of a sample as it is stored, and as ffmpeg is asked to give it: a 32-bit float. */
const STORED_BYTES = 2
const FLOAT_BYTES = 4
/** The value of the largest sample, which a float sample is a fraction of. */
const FULL_SCALE = 32_768
/** What ffprobe says of the sound's stream when asked for its codec and its rate. */
const STREAM = `pcm_s16le,${RATE}`
const SHOW = ["-show_entries", "stream=codec_name,sample_rate", "-of", "csv=p=0"]
/** How ffprobe and ffmpeg say that a file is not of the kind its demuxer reads. */
const NOT_THAT_KIND = "Invalid data found when processing input"
/** The side of the square an SVG is drawn into, in pixels, and where a PNG's header holds its two sides. */
const SIDE = 64
const PNG_WIDTH_AT = 16
const PNG_HEIGHT_AT = 20
const LIMIT_MS = 60_000
/** How many bytes a run may hand to its sink. */
const MAX_BYTES = 1_000_000

const failures = []

/** Prints a check's verdict and records a failure. */
function check(what, passed, detail = "") {
  console.log(`${passed ? "ok    " : "FAILED"} ${what}${passed || detail === "" ? "" : `: ${detail}`}`)
  if (!passed) failures.push(what)
}

/** Runs the checks of one subject. One that throws fails under the subject's name, and the next subject still runs. */
async function subject(what, run) {
  try {
    await run()
  } catch (error) {
    check(what, false, error instanceof Error ? error.message : String(error))
  }
}

/** Why the checks could not run: no failure of the package. */
class NotRun extends Error {}

/** The samples of the sound. They follow no curve, so a sample that was moved, smoothed or left out shows. */
function samples() {
  return Int16Array.from({ length: RATE }, (_, at) => ((at * 7919) % (2 * FULL_SCALE)) - FULL_SCALE)
}

/** A PCM WAV of the samples: the 44 bytes of its header, then each sample, low byte first. */
function wavOf(pcm) {
  const size = pcm.length * STORED_BYTES
  const wav = Buffer.alloc(44 + size)
  wav.write("RIFF", 0, "latin1")
  wav.writeUInt32LE(36 + size, 4)
  wav.write("WAVEfmt ", 8, "latin1")
  wav.writeUInt32LE(16, 16) // the bytes of the format that follow
  wav.writeUInt16LE(1, 20) // PCM
  wav.writeUInt16LE(1, 22) // one channel
  wav.writeUInt32LE(RATE, 24)
  wav.writeUInt32LE(RATE * STORED_BYTES, 28) // bytes a second
  wav.writeUInt16LE(STORED_BYTES, 32) // bytes a frame
  wav.writeUInt16LE(STORED_BYTES * 8, 34) // bits a sample
  wav.write("data", 36, "latin1")
  wav.writeUInt32LE(size, 40)
  pcm.forEach((sample, at) => wav.writeInt16LE(sample, 44 + at * STORED_BYTES))
  return wav
}

/** Whether `floats` holds the samples from `from` on and no other, each as the fraction of full scale it is. */
function isDecodingOf(floats, pcm, from = 0) {
  if (floats.length !== (pcm.length - from) * FLOAT_BYTES) return false
  return pcm.subarray(from).every((sample, at) => floats.readFloatLE(at * FLOAT_BYTES) === sample / FULL_SCALE)
}

/** What a run came to, for the line of a check that failed. */
function outcomeOf(ran) {
  if (!ran.ran) return JSON.stringify(ran.why)
  return `exit ${ran.result.code}: ${ran.result.stdout.trim()} ${ran.result.stderr.trim()}`
}

/** What a run printed, when the program ran and ended well. */
function printed(ran) {
  return ran.ran && ran.result.code === 0 ? ran.result.stdout.trim() : undefined
}

/** What the command says of the programs, checked line by line. A program it does not find leaves nothing to check. */
function checkCommand(work) {
  const said = spawnSync(process.execPath, [CLI, "programs", "--cwd", work], { encoding: "utf8" })
  if (said.error) throw said.error
  const lines = said.stdout.trim().split("\n")
  for (const line of lines) console.log(`  ${line}`)
  if (PROGRAMS.some((name) => lines.some((line) => line.startsWith(`${name}: not found.`)))) {
    throw new NotRun("a program was not found; see the lines above.")
  }
  check("programs ends with 0 when every program is found and lacks nothing", said.status === 0, said.stderr)
  for (const name of PROGRAMS) {
    const line = lines.find((one) => one.startsWith(`${name}: `)) ?? ""
    const told = line.slice(`${name}: `.length)
    const names = !told.startsWith("no answer") && /^[^,]+, at \//.test(told)
    check(`programs gives the version of ${name} and where it is`, names, line)
  }
}

/** The functions under check, bundled from the sources into `dir`. */
async function bundleInto(dir) {
  const outfile = join(dir, "bundle.mjs")
  await build({
    stdin: { contents: ENTRY, resolveDir: ROOT, loader: "ts" },
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
    outfile,
    logLevel: "silent",
  })
  return import(pathToFileURL(outfile).href)
}

/** The checks of the programs run on judged files, in `work`, a directory of `scratch`. */
async function checkRuns(lib, scratch, work) {
  // The settings the command read are read here the same way, so both parts look at the same programs.
  const options = lib.parseNamedOptions([], process.env, Object.values(lib.PROGRAM_SETTINGS))
  const ctx = { cwd: work, options, runtime: { cli: "check", env: process.env } }
  const programs = lib.createPrograms(ctx)
  const judged = async (path, run) => {
    const file = await lib.openJudged(path, ctx)
    try {
      return await run(file)
    } finally {
      await file.close()
    }
  }
  const probe = (file, demuxer) =>
    lib.runProgram(programs, {
      need: { program: "ffprobe" },
      inputs: [{ file, demuxer }],
      rest: SHOW,
      timeoutMs: LIMIT_MS,
    })

  const pcm = samples()
  writeFileSync(join(work, "tone.wav"), wavOf(pcm))

  await subject("ffprobe on a judged WAV", () =>
    judged("tone.wav", async (tone) => {
      const first = await probe(tone, "wav")
      check("ffprobe reads a judged WAV it is handed as a descriptor", printed(first) === STREAM, outcomeOf(first))
      const second = await probe(tone, "wav")
      check("a second run reads the same file from its start", printed(second) === STREAM, outcomeOf(second))
    }),
  )

  await subject("ffmpeg on a judged WAV", () =>
    judged("tone.wav", async (tone) => {
      const decode = async (options) => {
        const chunks = []
        const ran = await lib.runProgram(programs, {
          need: {
            program: "ffmpeg",
            outputProtocols: ["pipe"],
            muxers: ["f32le"],
            decoders: ["pcm_s16le"],
            encoders: ["pcm_f32le"],
          },
          inputs: [{ file: tone, demuxer: "wav", options }],
          rest: ["-map", "0:a:0", "-threads", "4", "-f", "f32le", "-"],
          bytes: { max: MAX_BYTES, take: (chunk) => void chunks.push(Buffer.from(chunk)) },
          timeoutMs: LIMIT_MS,
        })
        const floats = Buffer.concat(chunks)
        const whole = printed(ran) !== undefined && ran.result.bytes === floats.length
        return { whole, floats, said: `${floats.length} bytes; ${outcomeOf(ran)}` }
      }
      const all = await decode([])
      const each = all.whole && isDecodingOf(all.floats, pcm)
      check("ffmpeg decodes it into a sink, every sample as it was written", each, all.said)
      const half = await decode(["-ss", "0.5"])
      const latter = half.whole && isDecodingOf(half.floats, pcm, RATE / 2)
      check("an option of the input is told to that input", latter, half.said)
    }),
  )

  await subject("a list of files under a media file's name", async () => {
    writeFileSync(join(work, "list.wav"), "ffconcat version 1.0\nfile 'tone.wav'\n")
    const ran = await judged("list.wav", (list) => probe(list, "wav"))
    const refused = ran.ran && ran.result.code !== 0 && ran.result.stdout.trim() === ""
    check(
      "a list of files under a media file's name is read as the WAV it is said to be, and is none",
      refused && ran.result.stderr.includes(NOT_THAT_KIND),
      outcomeOf(ran),
    )
  })

  await subject("a QuickTime file", async () => {
    // The same samples in a QuickTime file, which takes a muxer of the build and no encoder.
    const ffmpeg = await programs.find("ffmpeg")
    const args = ["-v", "error", "-i", "tone.wav", "-c", "copy", "-f", "mov", "clip.mov"]
    execFileSync(ffmpeg.file, args, { cwd: work, argv0: basename(ffmpeg.path) })
    const ran = await judged("clip.mov", (clip) => probe(clip, "mov"))
    check(
      "ffprobe takes what holds the QuickTime demuxer to its file, and reads the file",
      printed(ran) === STREAM,
      outcomeOf(ran),
    )
  })

  await subject("rsvg-convert on a judged SVG", async () => {
    const square = `width="${SIDE}" height="${SIDE}"`
    writeFileSync(
      join(work, "mark.svg"),
      `<svg xmlns="http://www.w3.org/2000/svg" ${square}><rect ${square} fill="#f00"/></svg>`,
    )
    const draw = async (file) => {
      const chunks = []
      const ran = await lib.runProgram(programs, {
        need: { program: "rsvg-convert" },
        options: ["--format", "png", "--width", String(SIDE), "--height", String(SIDE)],
        file,
        bytes: { max: MAX_BYTES, take: (chunk) => void chunks.push(Buffer.from(chunk)) },
        timeoutMs: LIMIT_MS,
      })
      const png = Buffer.concat(chunks)
      const drawn =
        printed(ran) !== undefined &&
        png.subarray(1, 4).toString("latin1") === "PNG" &&
        png.readUInt32BE(PNG_WIDTH_AT) === SIDE &&
        png.readUInt32BE(PNG_HEIGHT_AT) === SIDE
      return { drawn, said: `${png.length} bytes; ${outcomeOf(ran)}` }
    }
    await judged("mark.svg", async (mark) => {
      const first = await draw(mark)
      check("rsvg-convert draws a judged SVG at the size it is told", first.drawn, first.said)
      // rsvg-convert reads on from where its file stands, so its second run needs an open of its own.
      const second = await draw(mark)
      check("a second run draws the same file, by an open of its own", second.drawn, second.said)
    })
  })

  await subject("what a build lacks", async () => {
    const lacking = await programs.check({ program: "ffmpeg", encoders: ["no_such_encoder"] })
    check(
      "a build is said to lack an encoder it does not hold, by name",
      !lacking.ready && lacking.reason === "build_lacks" && lacking.lacks.join() === "encoder no_such_encoder",
      JSON.stringify(lacking),
    )
  })

  await subject("a link on the way to a file", async () => {
    writeFileSync(join(work, "sub", "tone.wav"), "inside")
    mkdirSync(join(scratch, "elsewhere"))
    writeFileSync(join(scratch, "elsewhere", "tone.wav"), "outside")
    symlinkSync(join(work, "sub"), join(work, "to-sub"))
    symlinkSync(join(scratch, "elsewhere"), join(work, "to-elsewhere"))
    symlinkSync(join(scratch, "nothing"), join(work, "to-nothing"))
    const opening = (path) =>
      lib.openJudged(path, ctx).then(
        (file) => file.close().then(() => "opened"),
        (error) => `${error.code}: ${error.message}`,
      )
    const through = [
      await opening("to-sub/tone.wav"),
      await opening("to-elsewhere/tone.wav"),
      await opening("to-elsewhere/absent"),
      await opening("to-nothing/tone.wav"),
    ]
    check(
      "a file behind a link is refused, in the same words whatever the link leads to",
      through.every((one) => one === through[0] && one.startsWith("invalid_argument: A name on the way")),
      through.join(" | "),
    )
    const outside = [
      await opening(join(scratch, "elsewhere", "tone.wav")),
      await opening(join(scratch, "elsewhere", "absent")),
    ]
    check(
      "a file outside the working directory is refused, there or not",
      outside.every((one) => one === outside[0] && one.startsWith("forbidden:")),
      outside.join(" | "),
    )
    check("a file below the working directory is opened", (await opening("sub/tone.wav")) === "opened")
  })
}

/** Runs every check in a scratch directory, which is removed however the checks end. */
async function main() {
  if (!existsSync(CLI)) throw new NotRun("dist/cli.js is not built; run `pnpm run build` first.")
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), "check-programs-")))
  try {
    const work = join(scratch, "work")
    mkdirSync(join(work, "sub"), { recursive: true })
    checkCommand(work)
    await checkRuns(await bundleInto(scratch), scratch, work)
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

const runtime = typeof Bun !== "undefined" ? `Bun ${Bun.version}` : `Node.js ${process.version}`
console.log(`Checking under ${runtime} on ${process.platform}`)
try {
  await main()
} catch (error) {
  if (!(error instanceof NotRun)) throw error
  console.error(`not run: ${error.message}`)
  process.exit(EXIT_NOT_RUN)
}
if (failures.length > 0) {
  console.error(`${failures.length} check(s) failed.`)
  process.exit(EXIT_FAILED)
}
console.log("All checks passed.")
