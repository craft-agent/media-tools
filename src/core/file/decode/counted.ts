import type { Absent } from "../container/header"
import type { Ratio } from "../container/said"
import type { FileDecoded } from "../schemas"
import { fraction, seconds } from "../time"
import { evenlySpaced, type StreamTally } from "./lines"
import type { DecodeStream } from "./streams"

/**
 * What a result says of a stream that was decoded, worked out from the tally of its lines: the frames of a
 * video and when they come, the samples of a sound and when it starts and ends. A value that does not follow
 * from the lines is left out, with the reason. The time base is the unit of the times, and is given with them.
 */

/** A stream ffmpeg was handed, with what was counted of the lines it wrote for it. */
export type Counted = { stream: DecodeStream; tally: StreamTally }

/** Why a value is not given, each as a sentence that holds nothing of the file. */
const NO_FRAME = "No frame of the stream was decoded."
const NO_SAMPLE = "No sample of the stream was decoded."
const ONE_FRAME = "A stream of one frame has no spacing."
const UNTIMED = "A frame came without a timestamp, so the stream's times are not known."
const NO_BASE = "ffmpeg wrote no time base for the stream."
const NO_RATE = "ffmpeg wrote no sample rate for the stream."
const NOT_STORED = "ffprobe gives no time base for the stream, so its frames' times could not be kept as stored."
const OTHER_BASE = "ffmpeg wrote the stream's times in another time base than its own, so they are not the stored ones."
const PAST_NUMBER = "The time is past what a number holds."
const PICTURE_FRAMES = "The package reads a picture's frames itself: see `picture`."
const NO_CHANNELS = "ffprobe gives no channels to divide the decoded bytes by."
const NOT_IN_SAMPLES = "ffmpeg did not write the stream's times in samples, so its lines confirm no count and no time."
const NOT_HELD = "A line does not hold what its duration says, so the lines confirm no count and no time."
const DISAGREE =
  "The lines hold other bytes than their durations say for the header's channels, so they confirm no count."
const NO_COUNT = "The count of samples is not given, so the time of the last one does not follow."
const PAST_COUNT = "The count is past what a number holds."

/** The bytes of one decoded sample of one channel: ffmpeg is told to give samples of 16 bits. */
const SAMPLE_BYTES = 2n

/** A time in ticks of a stream's time base, and in the seconds that follow, to the microsecond. */
type Time = NonNullable<FileDecoded["first_frame"]>

/** The time `ticks` of `base` are, or none where a number does not hold the ticks. */
function timeOf(ticks: bigint, base: Ratio): Time | undefined {
  const time = fraction(ticks * BigInt(base.num), base.den)
  const count = Number(ticks)
  return time === undefined || !Number.isSafeInteger(count) ? undefined : { ticks: count, seconds: seconds(time) }
}

/** Keeps why values are not given, and gives none for each. */
function lacking(absent: Absent) {
  return (reason: string, ...names: string[]): undefined => {
    for (const name of names) absent[name] = reason
    return undefined
  }
}

/**
 * Why the times of a video's lines are not the times its frames are stored at, or none where they are: ffmpeg
 * was told the stream's own time base, and must have written the lines in it.
 */
function noStoredTimes({ stream, tally }: Counted): string | undefined {
  if (tally.lines === 0) return NO_FRAME
  if (tally.timeBase === undefined) return NO_BASE
  if (stream.timeBase === undefined) return NOT_STORED
  if (stream.timeBase.num !== tally.timeBase.num || stream.timeBase.den !== tally.timeBase.den) return OTHER_BASE
  return tally.untimed ? UNTIMED : undefined
}

/** How a video's frames are spaced, from the steps between their timestamps. */
function spacingOf(tally: StreamTally, base: Ratio): FileDecoded["spacing"] | string {
  const even = evenlySpaced(tally)
  if (even === undefined || tally.shortestStep === undefined || tally.longestStep === undefined) return ONE_FRAME
  const shortest = timeOf(tally.shortestStep, base)
  const longest = timeOf(tally.longestStep, base)
  return shortest === undefined || longest === undefined ? PAST_NUMBER : { even, shortest, longest }
}

/** The time base an entry gives: the unit of its times, so none where it gives no time. */
function unitOf(base: Ratio, ...times: readonly unknown[]): Ratio | undefined {
  return times.some((time) => time !== undefined) ? base : undefined
}

/**
 * What a result says of a video stream that was decoded. `ofPicture` is set for a stream of a picture file, whose
 * frames the package counts itself from the file's structure.
 */
function videoOf(counted: Counted, ofPicture: boolean): FileDecoded {
  const { stream, tally } = counted
  const absent: Absent = { ...stream.absent }
  const lack = lacking(absent)
  const entry: FileDecoded = {
    index: stream.index,
    type: "video",
    codec: stream.codec,
    attached_picture: stream.attachedPicture,
    frames: tally.lines,
    header_frames: ofPicture ? lack(PICTURE_FRAMES, "header_frames") : stream.headerFrames,
  }
  const base = tally.timeBase
  const why = noStoredTimes(counted)
  if (why !== undefined || base === undefined || tally.first === undefined || tally.last === undefined) {
    lack(why ?? NO_FRAME, "first_frame", "last_frame", "spacing")
    return { ...entry, absent }
  }
  const first = timeOf(tally.first, base) ?? lack(PAST_NUMBER, "first_frame")
  const last = timeOf(tally.last, base) ?? lack(PAST_NUMBER, "last_frame")
  const spaced = spacingOf(tally, base)
  const spacing = typeof spaced === "string" ? lack(spaced, "spacing") : spaced
  return {
    ...entry,
    time_base: unitOf(base, first, last, spacing),
    first_frame: first,
    last_frame: last,
    spacing,
    absent,
  }
}

/**
 * Why the lines of a sound confirm no count of its samples for the channels the header gives, or none where
 * they do: every line holds two bytes for each sample its duration says, in each of those channels. A header
 * whose channels are not the decoder's is told that way.
 */
function unconfirmed({ stream, tally }: Counted, bytesPerSample: bigint): string | undefined {
  if (stream.channels === undefined) return NO_CHANNELS
  if (bytesPerSample !== SAMPLE_BYTES * BigInt(stream.channels)) return DISAGREE
  return tally.ticks > BigInt(Number.MAX_SAFE_INTEGER) ? PAST_COUNT : undefined
}

/**
 * What a result says of a sound stream that was decoded. ffmpeg writes a sound's times in samples, so a line's
 * duration is the samples it holds. That is taken only where it shows: the stream's time base is one sample, and
 * every line holds the same bytes for each tick of its duration. Lines that do not show it give no count and no
 * time, since neither the sum of their durations nor the place of their first sample then follows from them.
 */
function audioOf(counted: Counted): FileDecoded {
  const { stream, tally } = counted
  const absent: Absent = { ...stream.absent }
  const lack = lacking(absent)
  const entry: FileDecoded = { index: stream.index, type: "audio", codec: stream.codec, channels: stream.channels }
  if (tally.lines === 0) {
    lack(NO_SAMPLE, "first_sample", "last_sample")
    return { ...entry, samples: 0, sample_rate: tally.sampleRate ?? lack(NO_SAMPLE, "sample_rate"), absent }
  }
  const sample_rate = tally.sampleRate ?? lack(NO_RATE, "sample_rate")
  const base = tally.timeBase
  const held = tally.bytesPerTick
  const inSamples = base !== undefined && base.num === 1 && base.den === tally.sampleRate
  if (base === undefined || !inSamples || held === undefined || held === false) {
    const why = base === undefined ? NO_BASE : inSamples ? NOT_HELD : NOT_IN_SAMPLES
    lack(why, "samples", "first_sample", "last_sample")
    return { ...entry, sample_rate, absent }
  }
  const why = unconfirmed(counted, held)
  const samples = why === undefined ? Number(tally.ticks) : lack(why, "samples")
  if (tally.untimed || tally.first === undefined || tally.last === undefined) {
    lack(UNTIMED, "first_sample", "last_sample")
    return { ...entry, samples, sample_rate, absent }
  }
  const first = timeOf(tally.first, base) ?? lack(PAST_NUMBER, "first_sample")
  const last =
    samples === undefined
      ? lack(NO_COUNT, "last_sample")
      : (timeOf(tally.last + (tally.lastDuration ?? 1n) - 1n, base) ?? lack(PAST_NUMBER, "last_sample"))
  return {
    ...entry,
    samples,
    sample_rate,
    time_base: unitOf(base, first, last),
    first_sample: first,
    last_sample: last,
    absent,
  }
}

/** The entry without the keys that hold nothing, and without an `absent` that names no value. */
function given(entry: FileDecoded): FileDecoded {
  const kept = Object.entries(entry).filter(([name, value]) =>
    name === "absent" ? Object.keys(value as Absent).length > 0 : value !== undefined,
  )
  return Object.fromEntries(kept) as FileDecoded
}

/** What a result says of a stream ffmpeg was handed, from the lines it wrote for it. */
export function decodedOf(counted: Counted, ofPicture: boolean): FileDecoded {
  return given(counted.stream.type === "video" ? videoOf(counted, ofPicture) : audioOf(counted))
}
