// The checks of the image write against the real ffprobe and ffmpeg, for `check-programs.mjs`: it hands over the
// functions the tools call, bundled from the sources, and its own ways of checking and of calling a tool through
// the built command line. Every call of the tool goes through that command line, as a harness calls it, and writes
// below an output directory of the script's scratch.
import { createHash } from "node:crypto"
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { isDeepStrictEqual } from "node:util"

const IMAGE_CREATE = "media_image_create"
const IMAGE_READ = "media_image_read"
const MEASURE = "measure"
/** The tool that holds a folder against its record, and the record's name in it. */
const RECORD_READ = "media_record_read"
const RECORD = "record.json"
/** The folder of an output directory that the folders of the calls lie in. */
const DOMAIN = "image"
/** Where the fixtures of the operations on pixels and of the frames lie in the package. */
const EDIT_FIXTURES = ["src", "core", "image", "edit", "fixtures"]
const FRAME_FIXTURES = ["src", "core", "pixels", "fixtures", "frames"]
/** The file of the edit fixtures that holds the cases, and the folder that keeps the pixels of each. */
const CASES = "cases.json"
const KEPT = "expected"
const PIXELS_ENDING = ".rgba"
const PNG_ENDING = ".png"
/** A picture of the edit fixtures with every pixel opaque, and one with alpha. */
const OPAQUE_PICTURE = "tones.png"
const ALPHA_PICTURE = "cutout.png"
/** The size of the opaque picture, in pixels. */
const OPAQUE_SIZE = { width: 9, height: 7 }
/** A JPEG whose orientation is a quarter turn, its size as stored, and that orientation. */
const TURNED = "jpeg-turned.jpg"
const TURNED_SIZE = { width: 21, height: 13 }
const QUARTER_TURN = { mirror: false, turn: 90 }
/** The programs that read a JPEG, which a result names both of. */
const DECODERS = ["ffprobe", "ffmpeg"]
/**
 * The finest and the coarsest quantizer of a range of a JPEG's, and one between them. The range lies inside the
 * scale, which goes from 2 to 31: a search that went by the scale's ends and not by the call's is then found out.
 */
const FINEST_QUANTIZER = 4
const COARSEST_QUANTIZER = 28
const QUANTIZER = 5
/** The same of a WebP's quality, whose scale goes from 0 to 100, and the most pixels on a side of a WebP. */
const COARSEST_QUALITY = 10
const FINEST_QUALITY = 90
const QUALITY = 80
const MAX_WEBP_SIDE = 16_383
/** The scale of each format that a range is given of: its name, and the two ends of the range that is given. */
const QUANTIZERS = { name: "quantizer", plural: "quantizers", finest: FINEST_QUANTIZER, coarsest: COARSEST_QUANTIZER }
const QUALITIES = { name: "quality", plural: "qualities", finest: FINEST_QUALITY, coarsest: COARSEST_QUALITY }
/** A canvas the picture with alpha is contained in with more than 256 colors, which a PNG stores as RGBA. */
const MANY_COLORS_CANVAS = { width: 130, height: 100 }
/** Nothing on any side of a canvas. */
const NO_SIDES = { left: 0, top: 0, right: 0, bottom: 0 }
/** The color a picture with alpha is laid over to be written as a JPEG. */
const BACKGROUND = "#ffffff"
/** The counts of a picture's alpha. */
const ALPHA_COUNTS = ["transparent", "partial", "opaque"]
/** The bytes of a pixel as 8-bit RGBA. */
const RGBA_BYTES = 4
const LIMIT_MS = 60_000
/** How many bytes a run may hand to its sink: more than the largest kept picture decodes to. */
const MAX_BYTES = 1_000_000
/**
 * What the check of each kind of kept case is made of: the operation a case describes, as a call lists it, and what
 * the case says the operation did, as a result says it.
 */
const KINDS = {
  fit: {
    operation: ({ mode, canvas, place, fill, rule }) => ({ op: "fit", mode, ...canvas, place, fill, rule }),
    said: ({ mapping: { scaled, x, y, filled, cut } }) => ({ scaled, x, y, filled, outside: cut }),
  },
  crop: {
    operation: ({ box }) => ({ op: "crop", ...box }),
    said: () => ({}),
  },
  trim: {
    operation: ({ at_least }) => ({ op: "trim", alpha_at_least: at_least }),
    said: ({ box }) => ({ box }),
  },
  flatten: {
    operation: ({ color }) => ({ op: "flatten", color }),
    said: () => ({}),
  },
  remove: {
    operation: ({ color, tolerance, by }) => ({ op: "remove", color, tolerance, by }),
    said: ({ matched, reached, unreached, unreached_box }) => ({ matched, reached, unreached, unreached_box }),
  },
  // A kept scaling is run where it is what a fit by containing does: see `isContained`.
  scale: {
    operation: ({ to, rule }) => ({ op: "fit", mode: "contain", ...to, place: "top_left", fill: "transparent", rule }),
    said: ({ to }) => ({ scaled: to, x: 0, y: 0, filled: NO_SIDES, outside: NO_SIDES }),
  },
}

/**
 * Whether a kept scaling is what a fit by containing does: it has no window, and its size is the one a `contain`
 * gives of its source on a canvas of that size. Worked out in whole numbers, so that a half, which goes upward, is
 * not lost.
 */
function isContained({ window, to }, { width, height }) {
  if (window !== undefined) return false
  const byWidth = to.width * height <= to.height * width
  const wide = byWidth ? to.width : Math.max(1, Math.floor((2 * width * to.height + height) / (2 * height)))
  const high = byWidth ? Math.max(1, Math.floor((2 * height * to.width + width) / (2 * width))) : to.height
  return wide === to.width && high === to.height
}

/** The SHA-256 of a file's bytes. */
function hashOf(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

/** The result of a call, which a refusal is none. */
function resultOf(printed) {
  if (printed.result === undefined) throw new Error(`refused: ${JSON.stringify(printed.error)}`)
  return printed.result
}

/** Stored pixels turned a quarter clockwise: the pixel at `(x, y)` is the stored one at `(y, height - 1 - x)`. */
function quarterTurned(rgba, { width, height }) {
  const turned = Buffer.alloc(rgba.length)
  for (let y = 0; y < width; y++) {
    for (let x = 0; x < height; x++) {
      const from = ((height - 1 - x) * width + y) * RGBA_BYTES
      turned.set(rgba.subarray(from, from + RGBA_BYTES), (y * height + x) * RGBA_BYTES)
    }
  }
  return turned
}

/** Whether a result's written file has a size in pixels. */
function isOfSize({ files: [file] }, { width, height }) {
  return file.width === width && file.height === height
}

/** Whether a refusal says that a program it needs is not there, and names it. */
function namesMissingProgram(error) {
  return (
    error?.code === "not_found" &&
    error.details?.reason === "program_missing" &&
    DECODERS.includes(error.details.program)
  )
}

/**
 * Checks the image write against the real programs. `root` is the package, `lib` the bundle of the functions the
 * tools call, `scratch` a directory that is removed afterwards, and the rest are the ways `check-programs.mjs`
 * has of checking, of calling a tool through the built command line and of saying how two values differ.
 */
export async function checkImageWrite({
  root,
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
}) {
  const edit = join(root, ...EDIT_FIXTURES)
  const frames = join(root, ...FRAME_FIXTURES)
  const work = join(scratch, "image-write")
  const out = join(scratch, "image-saved")
  mkdirSync(work)
  const flags = ["--output-dir", out]
  // What is written lies in the output directory, which a call may read only where its settings name it.
  const options = {
    ...lib.parseNamedOptions([], process.env, Object.values(lib.PROGRAM_SETTINGS)),
    output_dir: out,
  }
  const ctx = { cwd: work, options, runtime: { cli: "check", env: process.env } }
  const programs = lib.createPrograms(ctx)

  /** Puts a fixture into the working directory, and gives its name. */
  const put = (from, name) => {
    copyFileSync(join(from, name), join(work, name))
    return name
  }
  /** What the command line prints for a call of the image write. */
  const create = (path, more, env) => callThrough(IMAGE_CREATE, work, { path, ...more }, flags, env)
  /** The folders that calls have made and left below the output directory. */
  const folders = () => (existsSync(join(out, DOMAIN)) ? namesIn(join(out, DOMAIN)) : [])
  /** What a call that should be refused was refused with, and whether it left the folders as they were. */
  const refusedCall = (path, more, env) => {
    const before = folders()
    const { error } = create(path, more, env)
    return { error, unmade: isDeepStrictEqual(folders(), before) }
  }
  /**
   * The kept cases of a kind that a call can run: of the scalings those a fit by containing does. A case with
   * `after` starts from what the removal kept under that name left, and has that removal's case under `before`.
   */
  const keptCases = (kind) => {
    const { sources, [kind]: cases } = JSON.parse(readFileSync(join(edit, CASES), "utf8"))
    return cases
      .filter((one) => kind !== "scale" || isContained(one, sources[one.source]))
      .map((one) =>
        one.after === undefined ? one : { ...one, before: cases.find(({ expected }) => expected === one.after) },
      )
  }
  /** The pixels kept of a case. */
  const keptPixelsOf = ({ expected }) => readFileSync(join(edit, KEPT, `${expected}${PIXELS_ENDING}`))
  /** Runs `run` on a file a call may read, which is closed when it has settled. */
  const judged = async (path, run) => {
    const file = await lib.openJudged(path, ctx)
    try {
      return await run(file)
    } finally {
      await file.close()
    }
  }
  /** The pixels of a PNG, as the package reads them. */
  const pngPixels = (path) => judged(path, async (file) => (await lib.readPngPixels(lib.sourceOf(file))).data)
  /** The pixels of a PNG as ffmpeg decodes them to 8-bit RGBA. */
  const decodedPixels = (path) =>
    judged(path, async (file) => {
      const output = ["-pix_fmt", "rgba", "-threads", "4", "-c:v", "rawvideo", "-f", "rawvideo", "-"]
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
      const decoded = Buffer.concat(chunks)
      if (!ran.ran || ran.result.code !== 0 || ran.result.bytes !== decoded.length) {
        throw new Error(`ffmpeg did not decode ${basename(path)}: ${outcomeOf(ran)}`)
      }
      return decoded
    })
  /** The pixels of the first frame of the turned JPEG, as the package has the build decode them. */
  const storedPixels = (path) =>
    judged(path, async (file) => {
      const time = lib.startTimeLimit(LIMIT_MS)
      try {
        const how = { programs: lib.createPrograms({ ...ctx, signal: time.signal }), time }
        const read = await lib.readFramePixels(file, { kind: "jpeg", ...TURNED_SIZE }, how)
        if (read.pixels === undefined) throw new Error(`no frame: ${JSON.stringify(read)}`)
        return read.pixels.data
      } finally {
        time.end()
      }
    })
  /** How a kept case came out other than it is kept: nothing where it did not. */
  const differencesOf = async ({ operation, said }, kept) => {
    const source = put(edit, `${kept.source}${PNG_ENDING}`)
    // A case that starts from what a removal left has that removal run first, and is itself the last to run.
    const operations = [...("after" in kept ? [operation(kept.before)] : []), operation(kept)]
    const printed = create(source, { operations, format: "png", name: kept.expected })
    if (printed.result === undefined) return [`refused: ${JSON.stringify(printed.error)}`]
    const ran = printed.result.operations.at(-1)
    const [file] = printed.result.files
    const expected = { said: said(kept), size: { width: kept.width, height: kept.height } }
    const given = {
      said: Object.fromEntries(Object.keys(expected.said).map((key) => [key, ran[key]])),
      size: { width: file.width, height: file.height },
    }
    const differences = placesApart(given, expected)
    const pixels = keptPixelsOf(kept)
    const readings = [
      ["the package reads", await pngPixels(file.path)],
      ["ffmpeg decodes", await decodedPixels(file.path)],
    ]
    for (const [reader, read] of readings) {
      if (!pixels.equals(read)) differences.push(`${reader} other pixels: ${pixelsApart(read, pixels)}`)
    }
    return differences
  }
  /**
   * Holds the search of a range under a cap halfway between the files of its two ends, by what calls at one value
   * alone write. `write` makes a call of the format with more arguments. Gives what the ends take, and the range as
   * a call gives it.
   */
  const checkSearch = (write, { name, plural, finest, coarsest }) => {
    const alone = (value) => {
      const [written] = write({ [name]: value }).files
      return { size: written.size_bytes, bytes: hashOf(written.path) }
    }
    const [atFinest, atCoarsest] = [alone(finest).size, alone(coarsest).size]
    const range = { [`${name}_min`]: Math.min(finest, coarsest), [`${name}_max`]: Math.max(finest, coarsest) }
    const cap = Math.floor((atFinest + atCoarsest) / 2)
    const searched = write({ ...range, max_size_bytes: cap })
    const [file] = searched.files
    const { tried, [name]: taken } = file.encoding
    const values = tried.map((one) => one[name])
    const finer = tried.find((one) => one[name] === taken + Math.sign(finest - coarsest))
    const said = JSON.stringify({ atFinest, atCoarsest, cap, taken, tried, thresholds: searched.thresholds })
    check(
      `a range of ${plural} is tried at its finest first, then at its coarsest`,
      atCoarsest <= cap && cap < atFinest && values[0] === finest && values[1] === coarsest,
      said,
    )
    check(`no ${name} of the range is tried twice`, new Set(values).size === values.length, said)
    check(
      `the ${name} taken meets the cap, and \`thresholds\` says so`,
      values.includes(taken) && file.size_bytes <= cap && searched.thresholds?.[0]?.met === true,
      said,
    )
    // Two values can write files of one size, so the bytes are held and not their count.
    check(
      `the ${name} taken is the one the file was written at: a call at it alone writes the same bytes`,
      alone(taken).bytes === hashOf(file.path),
      said,
    )
    // Where the finest of the range is taken, none finer was tried: the cap is halfway, so it cannot be.
    check(
      `the ${name} one finer than the one taken was tried, and a call at it alone writes a file over the cap`,
      finer !== undefined && finer.size_bytes > cap && alone(finer[name]).size === finer.size_bytes,
      said,
    )
    return { atFinest, atCoarsest, range }
  }

  await subject("the kept cases of the image write", async () => {
    for (const [kind, how] of Object.entries(KINDS)) {
      const cases = keptCases(kind)
      let first
      for (const kept of cases) {
        const differences = await differencesOf(how, kept)
        if (differences.length === 0) continue
        first = `${kept.expected}: ${someOf(differences)}`
        break
      }
      check(
        `every kept ${kind} case comes out as its kept pixels, read back by the package and by ffmpeg, and its result says what the case says (${cases.length} cases)`,
        cases.length > 0 && first === undefined,
        first ?? "no case is kept",
      )
    }
  })

  // No kept case is stored as RGBA and no pixels are kept of this one: the two readers are held to each other.
  await subject("a PNG of the image write stored as RGBA", async () => {
    const fit = { op: "fit", mode: "contain", ...MANY_COLORS_CANVAS, place: "middle", fill: "transparent" }
    const source = put(edit, ALPHA_PICTURE)
    const [file] = resultOf(create(source, { operations: [{ ...fit, rule: "triangle" }], format: "png" })).files
    const own = await pngPixels(file.path)
    const decoded = await decodedPixels(file.path)
    const same = decoded.equals(own)
    check(
      "a PNG of the image write of more than 256 colors with alpha is stored as RGBA, and ffmpeg decodes of it the pixels the package reads",
      isDeepStrictEqual(file.stored, { color: "rgba", bits: 8 }) && same,
      same ? `stored is ${JSON.stringify(file.stored)}` : pixelsApart(decoded, own),
    )
  })

  await subject("what a call of the image write leaves", () => {
    const [kept] = keptCases("fit")
    const source = put(edit, `${kept.source}${PNG_ENDING}`)
    const args = { operations: [KINDS.fit.operation(kept)], format: "png", name: "left" }
    const before = hashOf(join(work, source))
    const first = resultOf(create(source, args))
    const [file] = first.files
    const names = [`${args.name}${PNG_ENDING}`, RECORD].sort()
    check(
      "a call of the image write leaves its file and its record in its folder, and nothing else",
      isDeepStrictEqual(namesIn(first.folder), names),
      namesIn(first.folder).join(),
    )
    const verify = { method: "verify", path: first.folder }
    const said = resultOf(callThrough(RECORD_READ, work, verify, flags))
    check(
      "the record read finds its record well formed, and its one file as recorded",
      said.record?.state === "well_formed" &&
        said.file_count === 1 &&
        said.match_count === 1 &&
        said.unnamed_count === 0,
      JSON.stringify(said),
    )
    check("the source holds the bytes it held before the call", hashOf(join(work, source)) === before)
    const written = hashOf(file.path)
    const second = resultOf(create(source, args))
    check(
      "the same call again makes a second folder, and leaves the first one's file as it was",
      second.folder !== first.folder &&
        dirname(second.folder) === dirname(first.folder) &&
        isDeepStrictEqual(namesIn(first.folder), names) &&
        hashOf(file.path) === written,
      `${first.folder} and ${second.folder}`,
    )
  })

  await subject("a JPEG source of the image write, and its turn", async () => {
    const source = put(frames, TURNED)
    const stored = await storedPixels(source)
    const plain = resultOf(create(source, { format: "png" }))
    const named = DECODERS.every((decoder) =>
      plain.programs.some((program) => program.name === decoder && program.version !== ""),
    )
    check(
      "a JPEG with no operation is written as stored, and said to be, with its orientation and both programs",
      isOfSize(plain, TURNED_SIZE) &&
        plain.written_as === "stored" &&
        isDeepStrictEqual(plain.source.orientation, QUARTER_TURN) &&
        named,
      JSON.stringify(plain),
    )
    const plainPixels = await pngPixels(plain.files[0].path)
    check(
      "its PNG holds the pixels the package has the build decode of the JPEG",
      Buffer.compare(plainPixels, stored) === 0,
      pixelsApart(plainPixels, stored),
    )
    const turned = resultOf(create(source, { operations: [{ op: "turn" }], format: "png" }))
    const turnedSize = { width: TURNED_SIZE.height, height: TURNED_SIZE.width }
    check(
      "with `turn` listed it is written a quarter turned, and said to be written as shown",
      isOfSize(turned, turnedSize) && turned.written_as === "shown",
      JSON.stringify(turned),
    )
    const turnedPixels = await pngPixels(turned.files[0].path)
    const expected = quarterTurned(stored, TURNED_SIZE)
    check(
      "every pixel of it is the stored one a quarter turn brings there",
      expected.equals(turnedPixels),
      pixelsApart(turnedPixels, expected),
    )
    const png = put(edit, ALPHA_PICTURE)
    const kept = resultOf(create(png, { operations: [{ op: "turn" }], format: "png" }))
    const sourcePixels = await pngPixels(join(work, png))
    const keptPixels = await pngPixels(kept.files[0].path)
    const same = Buffer.compare(keptPixels, sourcePixels) === 0
    check(
      "a PNG with `turn` listed is written as it is, and said to be written as stored",
      kept.written_as === "stored" && same,
      same ? `written_as is ${kept.written_as}` : pixelsApart(keptPixels, sourcePixels),
    )
  })

  await subject("a JPEG of the image write", () => {
    const source = put(edit, OPAQUE_PICTURE)
    const jpeg = (more) => resultOf(create(source, { format: "jpeg", chroma: "full", ...more }))

    const full = jpeg({ quantizer: QUANTIZER })
    const [file] = full.files
    check(
      "a JPEG at a quantizer is a JPEG of the picture's size, named `.jpg`, and said to be coded so",
      file.kind === "jpeg" &&
        isOfSize(full, OPAQUE_SIZE) &&
        file.name.endsWith(".jpg") &&
        isDeepStrictEqual(file.encoding, { quantizer: QUANTIZER, chroma: "full" }),
      JSON.stringify(file),
    )
    check(
      "its pixels are those ffmpeg decodes, said to be lossy, and every one is opaque",
      file.pixels.decoded_by === "ffmpeg" &&
        file.pixels.lossy === true &&
        file.alpha.opaque === OPAQUE_SIZE.width * OPAQUE_SIZE.height &&
        file.alpha.transparent === 0 &&
        file.alpha.partial === 0,
      JSON.stringify({ pixels: file.pixels, alpha: file.alpha }),
    )
    check("its bytes hold no name of the encoder", !readFileSync(file.path).includes("Lavc"), file.path)
    const half = jpeg({ quantizer: QUANTIZER, chroma: "half" }).files[0]
    check(
      "with `chroma` half its color is read back at half resolution along both axes",
      half.pixels.color?.across === 2 && half.pixels.color.down === 2,
      JSON.stringify(half.pixels),
    )

    const { atFinest, atCoarsest, range } = checkSearch(jpeg, QUANTIZERS)
    const smaller = Math.min(atFinest, atCoarsest)
    const over = jpeg({ ...range, max_size_bytes: smaller - 1 })
    check(
      "under a cap neither end of the range meets, the smaller of their two files is written, and the cap is answered as not met",
      // Of two files of one size the finer is the one written.
      over.files[0].encoding.quantizer === (atFinest <= atCoarsest ? FINEST_QUANTIZER : COARSEST_QUANTIZER) &&
        over.files[0].size_bytes === smaller &&
        over.files[0].encoding.tried.length === 2 &&
        over.thresholds?.[0]?.met === false,
      JSON.stringify({ atFinest, atCoarsest, encoding: over.files[0].encoding, thresholds: over.thresholds }),
    )

    const cutout = put(edit, ALPHA_PICTURE)
    const args = { format: "jpeg", quantizer: QUANTIZER, chroma: "full" }
    const { error, unmade } = refusedCall(cutout, args)
    check(
      "a picture with alpha is refused as a JPEG, naming `flatten`, and no folder is made",
      error?.code === "invalid_argument" && error.message.includes("flatten") && unmade,
      JSON.stringify({ error, unmade }),
    )
    const flat = resultOf(create(cutout, { ...args, operations: [{ op: "flatten", color: BACKGROUND }] }))
    check(
      "with `flatten` listed it is written",
      flat.files[0].kind === "jpeg" && folders().includes(basename(flat.folder)),
      JSON.stringify(flat),
    )
  })

  await subject("a WebP of the image write, by what the build has", async () => {
    const ready = await programs.check({ program: "ffmpeg", encoders: ["libwebp"] })
    if (!ready.ready && ready.reason !== "build_lacks") {
      throw new Error(`the build could not be asked: ${JSON.stringify(ready)}`)
    }
    const checked = ready.ready
      ? "the build has libwebp: a written WebP is checked"
      : "the build lacks libwebp: the refusal of a WebP is checked"
    console.log(`       ${checked}`)
    const source = put(edit, ALPHA_PICTURE)
    if (!ready.ready) {
      const { error, unmade } = refusedCall(source, { format: "webp", lossless: true })
      check(
        "a WebP is refused as not found, naming the encoder the build lacks, and no folder is made",
        error?.code === "not_found" &&
          error.details?.reason === "build_lacks" &&
          error.details.lacks?.includes("encoder libwebp") &&
          unmade,
        JSON.stringify({ error, unmade }),
      )
      return
    }

    const webp = (more) => resultOf(create(source, { format: "webp", ...more }))
    const own = resultOf(readThrough(work, IMAGE_READ, { method: MEASURE, path: source }))
    const [exact] = webp({ lossless: true }).files
    const read = resultOf(callThrough(IMAGE_READ, work, { method: MEASURE, path: exact.path }, flags))
    check(
      "a WebP written without loss is kept, and read back with the alpha and the colors of its source",
      exact.kind === "webp" &&
        isDeepStrictEqual(exact.encoding, { lossless: true }) &&
        exact.pixels.lossy === false &&
        isDeepStrictEqual(read.alpha, own.alpha) &&
        isDeepStrictEqual(read.colors, own.colors),
      JSON.stringify({ file: exact, read, source: own }),
    )
    const [lossy] = webp({ quality: QUALITY }).files
    check(
      "a WebP written at a quality is said to be lossy, and counts the alpha its source counts",
      lossy.pixels.lossy === true && ALPHA_COUNTS.every((count) => lossy.alpha[count] === own.alpha[count]),
      JSON.stringify({ pixels: lossy.pixels, alpha: lossy.alpha, source: own.alpha }),
    )
    const { atFinest, atCoarsest, range } = checkSearch(webp, QUALITIES)
    const smaller = Math.min(atFinest, atCoarsest)
    const over = webp({ ...range, max_size_bytes: smaller - 1 })
    check(
      "under a cap neither end of the range meets, the smaller of their two files is written, and the cap is answered as not met",
      // Of two files of one size the finer is the one written.
      over.files[0].encoding.quality === (atFinest <= atCoarsest ? FINEST_QUALITY : COARSEST_QUALITY) &&
        over.files[0].size_bytes === smaller &&
        over.files[0].encoding.tried.length === 2 &&
        over.thresholds?.[0]?.met === false,
      JSON.stringify({ atFinest, atCoarsest, encoding: over.files[0].encoding, thresholds: over.thresholds }),
    )
    const canvas = { width: MAX_WEBP_SIDE + 1, height: 10, place: "middle", fill: "transparent" }
    const operations = [{ op: "fit", mode: "pad", ...canvas }]
    const { error } = refusedCall(source, { operations, format: "webp", lossless: true })
    check(
      "a picture wider than a WebP holds is refused, naming the limit",
      error?.code === "invalid_argument" && error.details?.limit_side === MAX_WEBP_SIDE,
      JSON.stringify(error),
    )
  })

  await subject("the image write with no program to be found", async () => {
    // A `PATH` that holds no program, and none of the settings that name one.
    const empty = join(scratch, "image-no-programs")
    mkdirSync(empty)
    const env = { PATH: empty }
    const unread = refusedCall(put(frames, TURNED), { format: "png" }, env)
    check(
      "a JPEG source is refused as not found, naming the program, and no folder is made",
      namesMissingProgram(unread.error) && unread.unmade,
      JSON.stringify(unread),
    )
    const args = { format: "jpeg", quantizer: QUANTIZER, chroma: "full" }
    const unwritten = refusedCall(put(edit, OPAQUE_PICTURE), args, env)
    check(
      "a JPEG asked for of a PNG is refused the same way",
      namesMissingProgram(unwritten.error) && unwritten.unmade,
      JSON.stringify(unwritten),
    )
    const [kept] = keptCases("fit")
    const source = put(edit, `${kept.source}${PNG_ENDING}`)
    const fitted = resultOf(create(source, { operations: [KINDS.fit.operation(kept)], format: "png" }, env))
    const pixels = await pngPixels(fitted.files[0].path)
    const expected = keptPixelsOf(kept)
    check("a PNG fitted into a PNG is written all the same", expected.equals(pixels), pixelsApart(pixels, expected))
  })
}
