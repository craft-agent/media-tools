// The checks of the image write against the real ffprobe and ffmpeg, for `check-programs.mjs`: it hands over the
// functions the tools call, bundled from the sources, and its own ways of checking and of calling a tool through
// the built command line. Every call of the tool goes through that command line, as a harness calls it, and writes
// below an output directory of the script's scratch.
import { createHash } from "node:crypto"
import { copyFileSync, mkdirSync, readFileSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { isDeepStrictEqual } from "node:util"

const IMAGE_CREATE = "media_image_create"
/** The tool that holds a folder against its record, and the record's name in it. */
const RECORD_READ = "media_record_read"
const RECORD = "record.json"
/** Where the fixtures of the operations on pixels and of the frames lie in the package. */
const EDIT_FIXTURES = ["src", "core", "image", "edit", "fixtures"]
const FRAME_FIXTURES = ["src", "core", "pixels", "fixtures", "frames"]
/** The file of the edit fixtures that holds the cases, and the folder that keeps the pixels of each. */
const CASES = "cases.json"
const KEPT = "expected"
const PIXELS_ENDING = ".rgba"
const PNG_ENDING = ".png"
/** A picture of the edit fixtures with alpha. */
const ALPHA_PICTURE = "cutout.png"
/** A JPEG whose orientation is a quarter turn, its size as stored, and that orientation. */
const TURNED = "jpeg-turned.jpg"
const TURNED_SIZE = { width: 21, height: 13 }
const QUARTER_TURN = { mirror: false, turn: 90 }
/** The programs that read a JPEG, which a result names both of. */
const DECODERS = ["ffprobe", "ffmpeg"]
/** A canvas the picture with alpha is contained in with more than 256 colors, which a PNG stores as RGBA. */
const MANY_COLORS_CANVAS = { width: 130, height: 100 }
/** Nothing on any side of a canvas. */
const NO_SIDES = { left: 0, top: 0, right: 0, bottom: 0 }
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
}
