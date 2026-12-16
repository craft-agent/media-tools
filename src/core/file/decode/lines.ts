import { Buffer } from "node:buffer"
import type { ByteSink } from "../../exec"
import type { Ratio } from "../container/said"

/**
 * What ffmpeg writes when it is told `-f framecrc`: lines of ASCII, one for each frame it decoded, after lines
 * that start with `#` and say what each of its output streams is. A frame's line gives its stream, its two
 * timestamps, its duration, its size in bytes and a checksum, with commas between them:
 *
 *     0,       1024,       1024,     1024,     4608, 0xaa7367c7
 *
 * The layout is the same from FFmpeg 4.4 to 9.1. Of a frame's line the reader takes the stream, the timestamp
 * the frame is shown at, the duration and the size; of the lines above, a stream's time base and its sample
 * rate. No line is kept: each is counted into its stream's tally as it arrives, so a file of any length takes
 * the same memory.
 */

/** A whole number over a whole number above zero, as the spacing of frames is bounded by. */
type Bound = readonly [numerator: bigint, denominator: bigint]

/** What was counted of one stream ffmpeg wrote lines for. */
export type StreamTally = {
  /** The seconds one tick of the stream's times takes, as ffmpeg wrote it above the lines. */
  timeBase?: Ratio
  /** For a sound: the samples a second, as ffmpeg wrote it above the lines. */
  sampleRate?: number
  /** The lines of the stream: one for each frame the decoder gave. */
  lines: number
  /** The bytes of all its frames, as decoded: for a sound, those of its 16-bit samples. */
  bytes: bigint
  /** The sum of the lines' durations, in ticks. */
  ticks: bigint
  /** Whether a frame came without a timestamp, which leaves the stream's times unknown. */
  untimed: boolean
  /** The timestamp of the first line and of the last, in ticks. */
  first?: bigint
  last?: bigint
  /** The duration of the last line, in ticks. */
  lastDuration?: bigint
  /**
   * The bytes every line holds for one tick of its duration, where each line holds the same: of a sound whose
   * ticks are samples, the bytes of one sample over all its channels. `false` once a line's bytes were no such
   * multiple of its duration, so that no line's duration can be taken for what the line holds.
   */
  bytesPerTick?: bigint | false
  /** The least and the most a timestamp is past the one before it, in ticks; none for fewer than two lines. */
  shortestStep?: bigint
  longestStep?: bigint
  /**
   * What the timestamps leave of a spacing that fits them all: it is above `lower` and under `upper`. A frame
   * that is `k` lines after the first, `delta` ticks later, lies less than one tick from a spacing laid off from
   * the first only for a spacing between `(delta - 1) / k` and `(delta + 1) / k`, neither of them included.
   */
  lower?: Bound
  upper?: Bound
}

/** A tally with nothing counted. */
function emptyTally(): StreamTally {
  return { lines: 0, bytes: 0n, ticks: 0n, untimed: false }
}

/** Whether `a` is less than `b`: both denominators are above zero. */
function less(a: Bound, b: Bound): boolean {
  return a[0] * b[1] < b[0] * a[1]
}

/**
 * Whether the frames of a stream are evenly spaced, told by their timestamps: each is later than the one before
 * it, and one spacing, laid off from the first frame's timestamp, puts every later frame less than one tick from
 * its own. A tick is what a timestamp is rounded to, so a stream at 30,000 frames in 1,001 seconds whose times
 * are kept in milliseconds is evenly spaced, with steps of 33 and of 34. A whole tick off is none: where every
 * time is rounded the same way, down or to the nearest with a half always going one way, two rounded times are
 * less than a tick further apart or closer than the times they stand for. Undefined for fewer than two frames,
 * and where a frame has no timestamp.
 */
export function evenlySpaced(tally: StreamTally): boolean | undefined {
  const { shortestStep, lower, upper } = tally
  if (tally.untimed || shortestStep === undefined || lower === undefined || upper === undefined) return undefined
  return shortestStep > 0n && less(lower, upper)
}

/**
 * Thrown by the sink for what is no output of `-f framecrc`: a line that is neither a frame's nor one of those
 * above them, or a frame of a stream ffmpeg was not asked for. It stops the run, since nothing counted after it
 * would be a count of frames.
 */
export class UnreadableLines extends Error {
  constructor() {
    super("ffmpeg wrote a line that is none of a frame.")
    this.name = "UnreadableLines"
  }
}

/** The most characters of one line: a frame's line is under a hundred, also with the side data a build adds. */
const MAX_LINE_LENGTH = 4096

/** How ffmpeg writes that a frame has no timestamp: the least number 64 bits hold. */
const NO_TIMESTAMP = -(2n ** 63n)

/** A whole number as the lines hold one: at most the digits of 64 bits. */
const COUNT = String.raw`\d{1,20}`

/** The line that gives a stream's time base, and the one that gives a sound's sample rate. */
const TIME_BASE = new RegExp(`^#tb (${COUNT}): (${COUNT})/(${COUNT})$`)
const SAMPLE_RATE = new RegExp(`^#sample_rate (${COUNT}): (${COUNT})$`)

/**
 * A frame's line: the stream, the timestamp it is decoded at, the one it is shown at, its duration, its size and
 * its checksum. A build may write more after the checksum, which is not read.
 */
const FRAME = new RegExp(
  String.raw`^\s*(${COUNT}),\s*-?${COUNT},\s*(-?${COUNT}),\s*(-?${COUNT}),\s*(${COUNT}),\s*0x[0-9a-fA-F]+(?:,.*)?$`,
)

/** A whole number above zero that a number holds exactly, from its digits; none for any other. */
function positiveOf(digits: string): number | undefined {
  const value = Number(digits)
  return Number.isSafeInteger(value) && value > 0 ? value : undefined
}

/** The bytes a line holds for each tick of its duration, or `false` where they are no whole number above none. */
function perTick(duration: bigint, size: bigint): bigint | false {
  return duration > 0n && size > 0n && size % duration === 0n ? size / duration : false
}

/** Counts a frame's line into its stream's tally. */
function count(tally: StreamTally, timestamp: bigint, duration: bigint, size: bigint): void {
  const held = perTick(duration, size)
  if (tally.lines === 0) tally.bytesPerTick = held
  else if (tally.bytesPerTick !== held) tally.bytesPerTick = false
  tally.lines += 1
  tally.bytes += size
  tally.ticks += duration
  if (timestamp === NO_TIMESTAMP) {
    tally.untimed = true
    return
  }
  if (tally.first === undefined || tally.last === undefined) {
    tally.first = timestamp
  } else {
    const step = timestamp - tally.last
    if (tally.shortestStep === undefined || step < tally.shortestStep) tally.shortestStep = step
    if (tally.longestStep === undefined || step > tally.longestStep) tally.longestStep = step
    const after = BigInt(tally.lines - 1)
    const delta = timestamp - tally.first
    const lower: Bound = [delta - 1n, after]
    const upper: Bound = [delta + 1n, after]
    if (tally.lower === undefined || less(tally.lower, lower)) tally.lower = lower
    if (tally.upper === undefined || less(upper, tally.upper)) tally.upper = upper
  }
  tally.last = timestamp
  tally.lastDuration = duration
}

/** What takes the lines ffmpeg writes, and what it counted of each stream. */
export type LineCount = {
  /** Where the bytes ffmpeg writes on its standard output go. Throws `UnreadableLines` for what is no line. */
  sink: ByteSink
  /** What was counted of each stream so far, by the stream's place among those ffmpeg was asked for. */
  tallies: readonly StreamTally[]
  /**
   * Whether what arrived so far is whole: every stream has the line that gives its time base, which ffmpeg
   * writes above the frames, and the last line came to its end. What a program that ended well wrote is whole.
   */
  whole(): boolean
}

/**
 * Starts the count of the lines ffmpeg writes for `streams` output streams, of which it may write `maxBytes`.
 * A line that has not come to its end is not counted, so what a program that was stopped had written of its
 * last line counts for nothing.
 */
export function countLines(streams: number, maxBytes: number): LineCount {
  const tallies = Array.from({ length: streams }, emptyTally)
  let rest = ""

  /** The tally of the stream a line names, which must be one ffmpeg was asked for. */
  function tallyAt(digits: string): StreamTally {
    const tally = tallies[Number(digits)]
    if (tally === undefined) throw new UnreadableLines()
    return tally
  }

  function read(line: string): void {
    if (line.startsWith("#")) {
      const base = TIME_BASE.exec(line)
      if (base !== null) {
        const [num, den] = [positiveOf(base[2]!), positiveOf(base[3]!)]
        tallyAt(base[1]!).timeBase = num === undefined || den === undefined ? undefined : { num, den }
      }
      const rate = SAMPLE_RATE.exec(line)
      if (rate !== null) tallyAt(rate[1]!).sampleRate = positiveOf(rate[2]!)
      return
    }
    if (line === "") return
    const frame = FRAME.exec(line)
    if (frame === null) throw new UnreadableLines()
    count(tallyAt(frame[1]!), BigInt(frame[2]!), BigInt(frame[3]!), BigInt(frame[4]!))
  }

  return {
    tallies,
    whole: () => rest === "" && tallies.every(({ timeBase }) => timeBase !== undefined),
    sink: {
      max: maxBytes,
      take(chunk) {
        const text = rest + Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength).toString("latin1")
        const lines = text.split("\n")
        rest = lines.pop() ?? ""
        // The lines that came to their end are counted before what follows them is found to be none.
        for (const line of lines) {
          if (line.length > MAX_LINE_LENGTH) throw new UnreadableLines()
          read(line.endsWith("\r") ? line.slice(0, -1) : line)
        }
        if (rest.length > MAX_LINE_LENGTH) throw new UnreadableLines()
      },
    },
  }
}
