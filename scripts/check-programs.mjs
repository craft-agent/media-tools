// Checks the package against what `pnpm test` never runs alike on every system: the calls a write is made of, and
// the real ffprobe, ffmpeg and rsvg-convert. It checks what a call that writes leaves in its folder and what the
// record read then says of it, what the `programs` command finds, what the programs give when they are run on
// files the package judged, the pixels the package reads of each PNG, held to those the PNG specification gives
// and to those ffmpeg decodes, and what the file read gives of every fixture, the image read of its fixtures and
// of each picture's first frame, the audio read of a sound, and what the image write writes: its kept cases, what
// a call leaves, a JPEG's turn, the JPEG and the WebP ffmpeg writes, and its calls with no program to be found. A
// write and a run call the functions the tools call, from a bundle this script builds; a read and the image write
// run the tool through the built command line, as a harness does. The checks of the audio read are in
// `check-programs-audio.mjs`, and those of the image write in `check-programs-image.mjs`. The programs are those
// the package finds: on `PATH`, or where the variables of their settings name them.
//
// Usage: pnpm run build && node scripts/check-programs.mjs   (or: bun scripts/check-programs.mjs)
// Exit: 0 when every check passed, 1 when one failed, 2 when none failed and some could not run (no build, or a
// program not found).
import { build } from "esbuild"
import { execFileSync, spawnSync } from "node:child_process"
import {
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { basename, dirname, extname, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { isDeepStrictEqual } from "node:util"
import { checkAudio } from "./check-programs-audio.mjs"
import { checkImageWrite } from "./check-programs-image.mjs"

const ROOT = fileURLToPath(new URL("..", import.meta.url))
const CLI = join(ROOT, "dist", "cli.js")
/** The version a record names, which the entry point gives a call. */
const { version: VERSION } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"))
const EXIT_FAILED = 1
const EXIT_NOT_RUN = 2
const PROGRAMS = ["ffprobe", "ffmpeg", "rsvg-convert"]
/** What the functions under check are bundled from. */
const ENTRY = `
export { openJudged } from "./src/core/judged"
export { writeRecorded } from "./src/core/output/record"
export { createPrograms } from "./src/core/programs/call"
export { PROGRAM_SETTINGS } from "./src/core/programs/names"
export { runProgram } from "./src/core/programs/run"
export { readFramePixels } from "./src/core/pixels/frame"
export { sourceOf } from "./src/core/file/source"
export { readPngPixels } from "./src/core/pixels/png"
export { startTimeLimit } from "./src/core/result"
export { parseNamedOptions } from "./src/entry/settings"
export { readWavHeader, readWavSamples } from "./src/core/samples/wav"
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
/** The fixtures of the file read, and beside them what it gives of each under every build that was measured. */
const FIXTURES = join(ROOT, "src", "core", "file", "fixtures")
const EXPECTED = join(FIXTURES, "expected")
const EXPECTATION_ENDING = ".json"
/** The one file among the fixtures that is none: it describes them. */
const FIXTURES_README = "README.md"
/** The pictures whose first frame is read, and beside them the pixels kept of each. */
const FRAMES = join(ROOT, "src", "core", "pixels", "fixtures", "frames")
const FRAME_PIXELS = join(FRAMES, "expected")
const PIXELS_ENDING = ".rgba"
/** The PNGs whose pixels the package reads itself, and beside them the pixels the PNG specification gives of each. */
const PNGS = join(ROOT, "src", "core", "pixels", "fixtures")
const PNG_PIXELS = join(PNGS, "expected")
/** How the name of a PNG ends. */
const PNG_ENDING = ".png"
/**
 * The PNGs ffmpeg reads otherwise than the PNG specification does: it ignores the transparent color a gray PNG of
 * fewer than 8 bits names, and leaves every pixel opaque. Of these the red, green and blue alone are held to
 * ffmpeg's.
 */
const READ_OTHERWISE = ["gray2-trns.png", "gray4-trns.png"]
/** The fixtures of the image read, and beside them what it gives of each by the call kept with it. */
const IMAGE_FIXTURES = join(ROOT, "src", "core", "image", "fixtures")
const IMAGE_EXPECTED = join(IMAGE_FIXTURES, "expected")
/** The tool of the image read, and the method of it that measures. */
const IMAGE_READ = "media_image_read"
const MEASURE = "measure"
/** The bytes of a pixel as 8-bit RGBA, and the alpha of one that is opaque. */
const RGBA_BYTES = 4
const OPAQUE = 255
/** Where a pixel's alpha is among its bytes: the last of them. */
const ALPHA_AT = RGBA_BYTES - 1
/** The programs a result names when a frame was decoded. */
const DECODERS = ["ffprobe", "ffmpeg"]
/** The kind a picture is read as, by the ending of its name, and the size every one of them has. */
const FRAME_KINDS = { ".jpg": "jpeg", ".webp": "webp", ".gif": "gif" }
const FRAME_SIZE = { width: 21, height: 13 }
/** The picture that is cut short for a check, the name it is cut under, and how much of it is left. */
const CUT_FROM = "jpeg-420.jpg"
const CUT_AS = "jpeg-cut.jpg"
const CUT_PART = 0.7
/** What the read says of an ffmpeg that ended with an exit other than 0, which is how it ends on damage it stops at. */
const ENDED_BADLY = /^ffmpeg ended with exit [1-9]\d*\.$/
const READ = "media_file_read"
const METHODS = ["probe", "decode"]
/** The read that holds a folder against its record, and the tool the check writes as, with its domain's folder. */
const VERIFY = "media_record_read"
const WRITER = "media_check_create"
const DOMAIN = "check"
/** The files the check's call writes, each by its name with what it holds, and the name of its record. */
const WRITTEN = { "first.bin": "the first file", "second.bin": "the second, in two parts" }
const RECORD = "record.json"
/** The modes of what a call makes, a folder and a file, each private to its owner; and the bits that say so. */
const FOLDER_MODE = 0o700
const FILE_MODE = 0o600
const PERMISSION_BITS = 0o777
/** A hash that is no record's. */
const NO_HASH = "0".repeat(64)
/** What the command line prints for a call, and what it ends with for each: a result, or the error of a refusal. */
const PRINTED_EXIT = { result: 0, error: 1 }
/** How many of the places at which a read gave something else a failed check names. */
const MAX_PLACES = 5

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
  check(
    "programs ends with 0 when every program is found and lacks nothing every call needs",
    said.status === 0,
    said.stderr,
  )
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

/** What a read of a frame gave that is not the pixels expected, for the line of a check that failed. */
function frameApart({ pixels, failed, notRun, reported }, expected) {
  if (pixels === undefined) return JSON.stringify({ failed, notRun, reported })
  if (pixels.width !== FRAME_SIZE.width || pixels.height !== FRAME_SIZE.height) {
    return `the frame is ${pixels.width} by ${pixels.height} pixels`
  }
  return pixelsApart(pixels.data, expected)
}

/** Where bytes of pixels differ from those expected, for the line of a check that failed. */
function pixelsApart(given, expected) {
  if (given.length !== expected.length) return `${given.length} bytes, not ${expected.length}`
  let at = 0
  while (at < expected.length && given[at] === expected[at]) at++
  return `byte ${at} is ${given[at]}, not ${expected[at]}`
}

/** The names of the pictures whose pixels `dir` keeps. */
function keptPixels(dir) {
  return readdirSync(dir)
    .filter((kept) => kept.endsWith(PIXELS_ENDING))
    .map((kept) => kept.slice(0, -PIXELS_ENDING.length))
    .sort()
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

  await subject("the first frame of a picture", async () => {
    /** Reads the first frame of a picture of the working directory, with the real programs. */
    const frameOf = (name) =>
      judged(name, async (file) => {
        const time = lib.startTimeLimit(LIMIT_MS)
        try {
          const how = { programs: lib.createPrograms({ ...ctx, signal: time.signal }), time }
          return await lib.readFramePixels(file, { kind: FRAME_KINDS[extname(name)], ...FRAME_SIZE }, how)
        } finally {
          time.end()
        }
      })
    const pictures = keptPixels(FRAME_PIXELS)
    // A picture whose pixels were not kept, or pixels whose picture is gone, would be passed over without a word.
    const there = readdirSync(FRAMES)
      .filter((name) => Object.hasOwn(FRAME_KINDS, extname(name)))
      .sort()
    check(
      "the pixels that are kept are those of the pictures of the frames, each one's",
      isDeepStrictEqual(pictures, there),
      JSON.stringify({ kept: pictures, pictures: there }),
    )
    for (const name of pictures) {
      await subject(`the first frame of ${name}`, async () => {
        copyFileSync(join(FRAMES, name), join(work, name))
        const read = await frameOf(name)
        const expected = readFileSync(join(FRAME_PIXELS, `${name}${PIXELS_ENDING}`))
        const same =
          read.pixels !== undefined &&
          read.pixels.width === FRAME_SIZE.width &&
          read.pixels.height === FRAME_SIZE.height &&
          expected.equals(read.pixels.data)
        check(`the first frame of ${name} gives the pixels kept for it`, same, same ? "" : frameApart(read, expected))
      })
    }
    // A build left to itself fills in what it cannot decode of such a file and ends well.
    const whole = readFileSync(join(FRAMES, CUT_FROM))
    writeFileSync(join(work, CUT_AS), whole.subarray(0, Math.floor(whole.length * CUT_PART)))
    const cut = await frameOf(CUT_AS)
    const stopped =
      cut.pixels === undefined &&
      cut.failed?.reason === "program_failed" &&
      cut.failed.program === "ffmpeg" &&
      ENDED_BADLY.test(cut.failed.detail) &&
      cut.reported.length > 0
    check(
      "a JPEG that is cut short gives no pixels: its decoder stops at what it finds damaged, and says so",
      stopped,
      JSON.stringify({ pixels: cut.pixels && "some", failed: cut.failed, notRun: cut.notRun, reported: cut.reported }),
    )
  })

  await subject("the pixels of a PNG", async () => {
    const names = keptPixels(PNG_PIXELS)
    const there = readdirSync(PNGS)
      .filter((name) => extname(name) === PNG_ENDING)
      .sort()
    check(
      "the pixels that are kept are those of the PNGs, each one's",
      isDeepStrictEqual(names, there),
      JSON.stringify({ kept: names, pngs: there }),
    )
    check(
      "each PNG that ffmpeg reads otherwise is one of them",
      READ_OTHERWISE.every((name) => names.includes(name)),
      READ_OTHERWISE.join(", "),
    )
    for (const name of names) {
      await subject(`the pixels of ${name}`, async () => {
        copyFileSync(join(PNGS, name), join(work, name))
        const expected = readFileSync(join(PNG_PIXELS, `${name}${PIXELS_ENDING}`))
        await judged(name, async (file) => {
          const read = await lib.readPngPixels(lib.sourceOf(file))
          check(
            `the package reads of ${name} the pixels the PNG specification gives`,
            expected.equals(read.data),
            pixelsApart(read.data, expected),
          )
          // The package's own read of a frame forbids ffmpeg any conversion. This check asks for one: it holds
          // two readers of a PNG that share no code to each other, and ffmpeg gives a PNG in a layout of its
          // decoder's choosing. Asked for RGBA of it, every build that was measured gives the samples the file
          // holds, but for the alpha of the PNGs named above: FFmpeg 4.4.2, 5.1.9, 6.1.1, 7.1.6, 8.0.1, 8.1.2 and
          // 9.1 on arm64, and 6.1.1 on amd64.
          const layout = read.upperByte ? "rgba64be" : "rgba"
          const output = ["-pix_fmt", layout, "-threads", "4", "-c:v", "rawvideo", "-f", "rawvideo", "-"]
          const chunks = []
          const ran = await lib.runProgram(programs, {
            need: {
              program: "ffmpeg",
              outputProtocols: ["pipe"],
              muxers: ["rawvideo"],
              decoders: ["png"],
              encoders: ["rawvideo"],
              filters: ["scale"],
            },
            inputs: [{ file, demuxer: "png_pipe" }],
            rest: ["-map", "0:v:0", "-frames:v", "1", ...output],
            bytes: { max: MAX_BYTES, take: (chunk) => void chunks.push(Buffer.from(chunk)) },
            timeoutMs: LIMIT_MS,
          })
          const given = Buffer.concat(chunks)
          const whole = printed(ran) !== undefined && ran.result.bytes === given.length
          // Asked for 8 bits of a 16-bit sample ffmpeg rounds, where the specification's reading here is the upper
          // byte: the first of the two, which are big-endian.
          const sampleBytes = read.upperByte ? 2 : 1
          const eightBit = Uint8Array.from(
            { length: Math.ceil(given.length / sampleBytes) },
            (_, at) => given[at * sampleBytes],
          )
          const alphaHeld = !READ_OTHERWISE.includes(name)
          const compared = alphaHeld
            ? eightBit
            : eightBit.map((byte, at) => (at % RGBA_BYTES === ALPHA_AT ? read.data[at] : byte))
          const same = Buffer.compare(compared, read.data) === 0
          check(
            alphaHeld
              ? `ffmpeg decodes ${name} to the pixels the package reads`
              : `ffmpeg decodes ${name} to the red, green and blue the package reads; its alpha is not held`,
            whole && same,
            same ? outcomeOf(ran) : `${outcomeOf(ran)}; ${pixelsApart(compared, read.data)}`,
          )
        })
      })
    }
  })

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

/** Whether a value is an object with keys of its own, and no list. */
function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

/** What a value holds under a key of its own, or at a place of its list; nothing where it holds nothing there. */
function partAt(value, key) {
  return value !== null && typeof value === "object" && Object.hasOwn(value, key) ? value[key] : undefined
}

/**
 * Takes the value at a place out of a result, where it holds one: the keys from its root on, joined by dots, with
 * a number for a place in a list. What holds the value is an object, never a list: an expectation sets a list
 * apart as a whole, and takes no entry out of one.
 */
function drop(result, place) {
  const keys = place.split(".")
  const last = keys.pop()
  const holder = keys.reduce(partAt, result)
  if (isRecord(holder)) delete holder[last]
}

/**
 * What the read's command printed, as an expectation holds it: an error as it is, and a result without what the
 * builds give apart, and without three things once each is what it has to be. The path is the file's, the note is
 * a text, and each program has a name and a version, of which the name is held. One that is not stays as it is,
 * and so differs from the expectation.
 */
function heldOf(printed, path, apart) {
  if (printed.error !== undefined) return { error: printed.error }
  const { path: given, note, ...held } = printed.result
  if (given !== path) held.path = given ?? null
  if (typeof note !== "string" || note === "") held.note = note ?? null
  if (Array.isArray(held.programs)) {
    held.programs = held.programs.map((program) =>
      isRecord(program) && typeof program.version === "string" && program.version !== "" ? program.name : program,
    )
  }
  for (const place of apart) drop(held, place)
  return held
}

/** The places at which two values differ, each with what was given and what was expected. */
function placesApart(given, expected, path = []) {
  if (isDeepStrictEqual(given, expected)) return []
  const both = [given, expected]
  const keys = both.every(isRecord)
    ? [...new Set(both.flatMap((value) => Object.keys(value)))]
    : both.every(Array.isArray) && given.length === expected.length
      ? given.map((_, at) => at)
      : undefined
  if (keys === undefined) return [`${path.join(".")} is ${JSON.stringify(given)}, not ${JSON.stringify(expected)}`]
  return keys.flatMap((key) => placesApart(partAt(given, key), partAt(expected, key), [...path, key]))
}

/**
 * What the command line prints for a call of `tool` in `dir`: a result or an error and nothing beside it, from a
 * run that ended as the command line ends for that. `flags` are the settings of the call, and the run has this
 * process's environment unless it is given another.
 */
function callThrough(tool, dir, args, flags = [], env = process.env) {
  // A tool of one method names none.
  const what = args.method === undefined ? tool : `${tool} ${args.method}`
  const ran = spawnSync(process.execPath, [CLI, "run", tool, "--cwd", dir, ...flags], {
    input: JSON.stringify(args),
    encoding: "utf8",
    timeout: LIMIT_MS,
    env,
  })
  if (ran.error) throw ran.error
  let printed
  try {
    printed = JSON.parse(ran.stdout)
  } catch {
    throw new Error(`${what} printed no JSON: ${ran.stdout.trim()} ${ran.stderr.trim()}`)
  }
  const kinds = isRecord(printed) ? Object.keys(printed) : []
  const [kind] = kinds
  if (kinds.length !== 1 || !Object.hasOwn(PRINTED_EXIT, kind) || !isRecord(printed[kind])) {
    throw new Error(`${what} printed neither a result nor an error alone: ${ran.stdout.trim()}`)
  }
  if (ran.signal !== null || ran.status !== PRINTED_EXIT[kind]) {
    const ended = ran.signal ?? `exit ${ran.status}`
    throw new Error(`${what} printed its ${kind} and ended with ${ended}, not with exit ${PRINTED_EXIT[kind]}.`)
  }
  return printed
}

/**
 * What the command of a read prints for a call of `tool` on a file in `dir`, under the settings every call has.
 * The run has this process's environment unless it is given another.
 */
function readThrough(dir, tool, args, env) {
  return callThrough(tool, dir, args, [], env)
}

/**
 * The files of `fixtures` that `expected` keeps a JSON file for, by name; the check of `checkName` holds them to
 * the files that are there.
 */
async function expectedFixtures(fixtures, expected, checkName) {
  let names = []
  await subject(checkName, () => {
    names = readdirSync(expected)
      .filter((file) => file.endsWith(EXPECTATION_ENDING))
      .map((file) => file.slice(0, -EXPECTATION_ENDING.length))
      .sort()
    const there = readdirSync(fixtures, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name !== FIXTURES_README)
      .map((entry) => entry.name)
    const bare = there.filter((name) => !names.includes(name))
    const stray = names.filter((name) => !there.includes(name))
    check(
      checkName,
      there.length > 0 && bare.length === 0 && stray.length === 0,
      `${there.length} fixtures; none for [${bare.join(", ")}], and no fixture for [${stray.join(", ")}]`,
    )
  })
  return names
}

/** The first of the places at which a read gave something else, and how many more there are. */
function someOf(differences) {
  const omitted = differences.length > MAX_PLACES ? `; and ${differences.length - MAX_PLACES} more` : ""
  return differences.slice(0, MAX_PLACES).join("; ") + omitted
}

/**
 * The file read on every fixture, through the built command line: each method gives what its expectation holds,
 * which is all the package reads itself, and of what a program reads what the measured builds give alike.
 */
async function checkFixtures(scratch) {
  const dir = join(scratch, "fixtures")
  mkdirSync(dir)
  const names = await expectedFixtures(
    FIXTURES,
    EXPECTED,
    "every fixture of the file read has an expectation, and every expectation a fixture",
  )
  for (const name of names) {
    const checkName = `${READ} gives of ${name} what its expectation holds`
    await subject(checkName, () => {
      const expectation = JSON.parse(readFileSync(join(EXPECTED, `${name}${EXPECTATION_ENDING}`), "utf8"))
      const path = join(dir, name)
      copyFileSync(join(FIXTURES, name), path)
      const differences = METHODS.flatMap((method) => {
        const printed = readThrough(dir, READ, { method, path: name })
        const held = heldOf(printed, path, expectation.apart?.[method] ?? [])
        return placesApart(held, expectation[method]).map((place) => `${method}: ${place}`)
      })
      check(checkName, differences.length === 0, someOf(differences))
    })
  }
}

/**
 * The image read on each of its fixtures, through the built command line, by the call kept for it: the result is
 * what is kept, on every system and under every runtime, since no program reads a PNG.
 */
async function checkMeasures(scratch) {
  const dir = join(scratch, "measures")
  mkdirSync(dir)
  const names = await expectedFixtures(
    IMAGE_FIXTURES,
    IMAGE_EXPECTED,
    "every fixture of the image read has a kept call, and every kept call a fixture",
  )
  for (const name of names) {
    const checkName = `${IMAGE_READ} gives of ${name} what is kept for it`
    await subject(checkName, () => {
      const kept = JSON.parse(readFileSync(join(IMAGE_EXPECTED, `${name}${EXPECTATION_ENDING}`), "utf8"))
      const path = join(dir, name)
      copyFileSync(join(IMAGE_FIXTURES, name), path)
      const printed = readThrough(dir, IMAGE_READ, { method: MEASURE, path: name, ...kept.arguments })
      const differences = placesApart(heldOf(printed, path, []), kept.result)
      check(checkName, differences.length === 0, someOf(differences))
    })
  }
}

/** What 8-bit RGBA pixels count: how many there are, how many by their alpha, and how many colors the opaque have. */
function countsOf(rgba) {
  const counts = { count: rgba.length / RGBA_BYTES, transparent: 0, partial: 0, opaque: 0 }
  const colors = new Set()
  for (let at = 0; at < rgba.length; at += RGBA_BYTES) {
    const alpha = rgba[at + ALPHA_AT]
    if (alpha === 0) counts.transparent++
    else if (alpha < OPAQUE) counts.partial++
    else {
      counts.opaque++
      colors.add((rgba[at] << 16) | (rgba[at + 1] << 8) | rgba[at + 2])
    }
  }
  return { ...counts, distinct: colors.size }
}

/**
 * The image read on every picture whose first frame is kept, through the built command line: its result names the
 * build of each program that read the file, and its counts are those of the pixels kept for the frame, which this
 * script takes on its own.
 */
async function checkFrameMeasures(scratch) {
  const dir = join(scratch, "frames")
  mkdirSync(dir)
  for (const name of keptPixels(FRAME_PIXELS)) {
    const checkName = `${IMAGE_READ} measures the first frame of ${name}, and names the builds that read it`
    await subject(checkName, () => {
      copyFileSync(join(FRAMES, name), join(dir, name))
      const printed = readThrough(dir, IMAGE_READ, { method: MEASURE, path: name })
      const result = printed.result ?? {}
      const given = {
        decoded_by: result.pixels?.decoded_by,
        count: result.pixels?.count,
        transparent: result.alpha?.transparent,
        partial: result.alpha?.partial,
        opaque: result.alpha?.opaque,
        distinct: result.colors?.distinct,
      }
      const kept = readFileSync(join(FRAME_PIXELS, `${name}${PIXELS_ENDING}`))
      const expected = { decoded_by: "ffmpeg", ...countsOf(kept) }
      const named =
        Array.isArray(result.programs) &&
        DECODERS.every((decoder) =>
          result.programs.some(
            (program) => program?.name === decoder && typeof program.version === "string" && program.version !== "",
          ),
        )
      check(
        checkName,
        isDeepStrictEqual(given, expected) && named,
        JSON.stringify({ given, expected, programs: result.programs, error: printed.error }),
      )
    })
  }
}

/** The names a folder holds, sorted. */
function namesIn(dir) {
  return readdirSync(dir).sort()
}

/** The permissions of what a name holds, a link not followed. */
function modeOf(path) {
  return lstatSync(path).mode & PERMISSION_BITS
}

/** What a call that should fail failed with; undefined where it did not fail. */
function failureOf(run) {
  return run.then(
    () => undefined,
    (error) => error,
  )
}

/**
 * A call that writes, on the file system at hand, and the record read on what it left. What keeps a write to its
 * names is another set of calls on each system, so this is where each system's are run for real: a folder is made
 * and its files are named, the record is written last, and the built command line holds the folder against it.
 */
async function checkRecord(lib, scratch) {
  const work = join(scratch, "record-work")
  const out = join(scratch, "saved")
  const elsewhere = join(scratch, "record-elsewhere")
  for (const dir of [work, elsewhere, join(work, "other")]) mkdirSync(dir)
  writeFileSync(join(work, "clip.bin"), "the clip")
  // The clip's bytes under another name, and other bytes as long under the clip's name.
  writeFileSync(join(work, "renamed.bin"), "the clip")
  writeFileSync(join(work, "other", "clip.bin"), "THE CLIP")
  const encoded = (text) => new TextEncoder().encode(text)
  /** The context of a call that writes below `outputDir`, as an entry point gives it. */
  const context = (outputDir) => ({
    cwd: work,
    options: { output_dir: outputDir },
    runtime: { cli: "check", env: process.env, version: VERSION },
  })
  /** One call: a source taken, two files written, the second as it comes, and the record. */
  const write = async (ctx) => {
    const file = await lib.openJudged("clip.bin", ctx)
    try {
      return await lib.writeRecorded(WRITER, ctx, async (recording) => {
        const clip = await recording.source(file)
        await recording.write("first.bin", encoded(WRITTEN["first.bin"]))
        const parts = (async function* () {
          yield encoded("the second, ")
          yield encoded("in two parts")
        })()
        await recording.write("second.bin", parts)
        return recording.finish({ arguments: { path: clip }, programs: [] })
      })
    } finally {
      await file.close()
    }
  }
  /** What the record read says of a folder, through the built command line, given the output directory. */
  const verify = (path, more = {}) =>
    callThrough(VERIFY, work, { method: "verify", path, ...more }, ["--output-dir", out]).result

  let made
  await subject("a call writes its folder and its record", async () => {
    made = await write(context(out))
    const second = await write(context(out))
    const names = [...Object.keys(WRITTEN), RECORD].sort()
    const whole =
      isDeepStrictEqual(namesIn(made.folder), names) &&
      Object.entries(WRITTEN).every(([name, text]) => readFileSync(join(made.folder, name), "utf8") === text)
    check("a call's folder holds its files whole and its record, and nothing else", whole, namesIn(made.folder).join())
    const placed = dirname(made.folder) === join(out, DOMAIN)
    check("a call's folder lies in the folder of its tool's domain, below the output directory", placed, made.folder)
    const modes = [modeOf(made.folder), ...names.map((name) => modeOf(join(made.folder, name)))]
    const kept = modes[0] === FOLDER_MODE && modes.slice(1).every((mode) => mode === FILE_MODE)
    check("the folder has the mode 700 and each file the mode 600", kept, modes.map((mode) => mode.toString(8)).join())
    const beside = dirname(second.folder) === dirname(made.folder) && second.folder !== made.folder
    check("a second call takes a folder of its own, beside the first one's", beside, second.folder)
    const record = readFileSync(made.record, "utf8")
    const stated = JSON.parse(record)
    check("the record holds no `/` and no `\\`, so no path", !/[\\/]/.test(record), record)
    const sourced =
      isDeepStrictEqual(stated.arguments, { path: { source: 0 } }) && stated.sources[0]?.name === "clip.bin"
    check("the record gives a path among the arguments as the source it names", sourced, record)
    check("the record names the version the call was given", stated.package_version === VERSION, stated.package_version)
  })
  if (made === undefined) return

  await subject("the record read holds the folder against its record", () => {
    const sources = ["clip.bin", "renamed.bin", join("other", "clip.bin")]
    const said = verify(made.folder, { record_sha256: made.record_sha256, sources })
    const matches = said.record?.state === "well_formed" && said.file_count === 2 && said.match_count === 2
    check("the folder a call wrote verifies, read from the output directory", matches, JSON.stringify(said.files))
    check("the folder holds nothing its record does not name", said.unnamed_count === 0, JSON.stringify(said.unnamed))
    check("the record is the one whose hash the call gave", said.record?.pinned === "same", said.record?.sha256)
    // The source where it lay and its bytes under another name are the source; its name with other bytes is not.
    const states = said.given?.map((file) => file.state)
    const source =
      isDeepStrictEqual(states, ["source", "source", "none"]) && isDeepStrictEqual(said.sources?.[0]?.given, [0, 1])
    check(
      "a file a caller names is told to be a source of the record by its bytes, whatever its name",
      source,
      JSON.stringify(said.given),
    )
  })

  const copied = join(work, "copied")
  await subject("the record read holds a copy of the folder against its record", () => {
    cpSync(made.folder, copied, { recursive: true })
    const moved = verify("copied", { record_sha256: NO_HASH, sources: [join("copied", RECORD)] })
    const matches = moved.record?.state === "well_formed" && moved.match_count === 2 && moved.path === copied
    check("a folder copied to another directory verifies there", matches, JSON.stringify(moved.files))
    check("a hash that is not the record's says the record is another one", moved.record?.pinned === "other")
    check("a file that is no source of the record is told to be none", moved.given?.[0]?.state === "none")

    // Another spelling of a file's name is that file on a volume that folds case, and another name elsewhere.
    renameSync(join(copied, "first.bin"), join(copied, "FIRST.BIN"))
    const folds = existsSync(join(copied, "first.bin"))
    const respelled = verify("copied")
    // The folder lists the file under its new spelling alone, or the volume did not take the spelling at all.
    const spelled = namesIn(copied).includes("FIRST.BIN") && !namesIn(copied).includes("first.bin")
    const taken =
      spelled &&
      (folds
        ? respelled.match_count === 2 && respelled.unnamed_count === 0
        : respelled.match_count === 1 && isDeepStrictEqual(respelled.unnamed, [{ name: "FIRST.BIN", kind: "file" }]))
    const volume = folds ? "that file, on a volume that folds case" : "another name, on a volume that does not"
    const found = JSON.stringify([respelled.files, respelled.unnamed])
    check(`a file under another spelling of its name is ${volume}`, taken, found)
    renameSync(join(copied, "FIRST.BIN"), join(copied, "first.bin"))

    writeFileSync(join(copied, "first.bin"), "the first filE")
    unlinkSync(join(copied, "second.bin"))
    writeFileSync(join(copied, "notes.txt"), "a note")
    const changed = verify("copied")
    const named = isDeepStrictEqual(changed.files, [
      { name: "first.bin", state: "differ", differs_in: "bytes" },
      { name: "second.bin", state: "missing" },
    ])
    const files = JSON.stringify(changed.files)
    check("a changed byte names its file, and a file that is gone is missing, not different", named, files)
    const unnamed = isDeepStrictEqual(changed.unnamed, [{ name: "notes.txt", kind: "file" }])
    check("a name the record does not name is listed with what it is", unnamed, JSON.stringify(changed.unnamed))

    // A link is never followed, also where it leads to the very bytes the record names.
    unlinkSync(join(copied, "first.bin"))
    symlinkSync(join(made.folder, "first.bin"), join(copied, "first.bin"))
    const linked = verify("copied").files?.find((file) => file.name === "first.bin")
    const told = isDeepStrictEqual(linked, { name: "first.bin", state: "differ", differs_in: "kind", kind: "link" })
    check("a file is not read through a link when a folder is verified", told, JSON.stringify(linked))
    // Neither is the folder itself: a link to it is refused, wherever it leads.
    symlinkSync(copied, join(work, "to-copied"))
    const through = callThrough(VERIFY, work, { method: "verify", path: "to-copied" }, ["--output-dir", out]).error
    check("a folder is not verified through a link", through?.code === "invalid_argument", JSON.stringify(through))

    writeFileSync(join(copied, RECORD), "{ no record")
    const malformed = verify("copied")
    const said =
      malformed.record?.state === "malformed" &&
      [malformed.file_count, malformed.files, malformed.unnamed].every((part) => part === undefined) &&
      malformed.absent?.files === "record_malformed"
    check("a malformed record gives a result that says so, and no file is compared", said, JSON.stringify(malformed))
    const none = verify(".")
    const absent = none.record?.state === "absent"
    check("a folder without a record gives a result that says so", absent, JSON.stringify(none.record))
  })

  await subject("a call writes nowhere but below an output directory that qualifies", async () => {
    // The folder of the tool's domain is a link: nothing is written through it, wherever it leads.
    const linked = join(scratch, "linked")
    mkdirSync(linked)
    symlinkSync(elsewhere, join(linked, "check"))
    const refused = await failureOf(write(context(linked)))
    const kept = refused?.code === "forbidden" && namesIn(elsewhere).length === 0
    check(
      "a link on the way to a call's folder is not written through",
      kept,
      `${refused?.code}: ${namesIn(elsewhere)}`,
    )
    // The directory the tools are installed in is no output directory, and neither is one inside it.
    const inside = join(ROOT, "dist", "saved")
    try {
      const own = await failureOf(write({ ...context(inside), ownDir: ROOT }))
      const none = own?.code === "forbidden" && !existsSync(inside)
      check("an output directory inside the directory the tools are installed in is refused", none, own?.code)
    } finally {
      // A write that was not refused left it there, outside the scratch directory.
      rmSync(inside, { recursive: true, force: true })
    }
  })
}

/** Runs every check in a scratch directory, which is removed however the checks end. */
async function main() {
  if (!existsSync(CLI)) throw new NotRun("dist/cli.js is not built; run `pnpm run build` first.")
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), "check-programs-")))
  try {
    const work = join(scratch, "work")
    mkdirSync(join(work, "sub"), { recursive: true })
    const lib = await bundleInto(scratch)
    // A write needs no program, so it is checked before the programs are looked for.
    await checkRecord(lib, scratch)
    checkCommand(work)
    await checkRuns(lib, scratch, work)
    await checkFixtures(scratch)
    await checkMeasures(scratch)
    await checkFrameMeasures(scratch)
    await checkAudio({ root: ROOT, lib, scratch, check, subject, readThrough, heldOf, placesApart, someOf })
    await checkImageWrite({
      root: ROOT,
      lib,
      scratch,
      check,
      subject,
      callThrough,
      readThrough,
      namesIn,
      outcomeOf,
      pixelsApart,
      placesApart,
      someOf,
    })
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

const runtime = typeof Bun !== "undefined" ? `Bun ${Bun.version}` : `Node.js ${process.version}`
console.log(`Checking under ${runtime} on ${process.platform}`)
let notRun
try {
  await main()
} catch (error) {
  if (!(error instanceof NotRun)) throw error
  notRun = error.message
  console.error(`not run: ${notRun}`)
}
if (failures.length > 0) {
  console.error(`${failures.length} check(s) failed.`)
  process.exit(EXIT_FAILED)
}
if (notRun !== undefined) process.exit(EXIT_NOT_RUN)
console.log("All checks passed.")
