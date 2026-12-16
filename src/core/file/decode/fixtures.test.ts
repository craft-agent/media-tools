import { describe, expect, test } from "bun:test"
import { readdirSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { NEWEST, OLDEST, decoding, type RecordedBuild } from "../file.testing"
import { isPicture, type Kind } from "../kinds"
import type { FileDecoded } from "../schemas"
import { decodedOf } from "./counted"
import { countedOf, streamsOf } from "./decode.testing"
import { countLines } from "./lines"

/**
 * What a decode says of every fixture, from what the oldest and the newest of the measured builds printed for it:
 * the recording of ffprobe says which streams there are, and that of ffmpeg holds a line for each frame. No
 * program runs here.
 */

/** How the name of a recording of what ffmpeg wrote ends. */
const RECORDING = ".framecrc"

/** The fixtures no build decodes: ffmpeg ended badly on each, and wrote no line. */
const FAILED: readonly string[] = ["animated.webp", "animated-alpha.webp", "animated-lossless.webp"]

/** The kind of a fixture's picture, by the end of its name; none for a video or a sound. */
const PICTURES: Readonly<Record<string, Kind>> = { png: "png", jpg: "jpeg", gif: "gif", webp: "webp", ico: "ico" }

/**
 * One stream of a result in a line: its place and type; for a video its frames `of` those the header counts, the
 * ticks of its first and its last frame over the ticks of a second, and how its frames are spaced with the
 * shortest and the longest step where that is not even; for a sound its samples, and the ticks of its first and
 * its last sample.
 */
function brief(entry: FileDecoded): string {
  if (entry.type === "audio") {
    return `${entry.index} audio ${entry.samples} ${entry.first_sample?.ticks}..${entry.last_sample?.ticks}/${entry.time_base?.den}`
  }
  const { spacing } = entry
  const times =
    entry.first_frame === undefined
      ? ""
      : ` ${entry.first_frame.ticks}..${entry.last_frame?.ticks}/${entry.time_base?.den}`
  const spaced =
    spacing === undefined ? "" : spacing.even ? " even" : ` uneven ${spacing.shortest.ticks}-${spacing.longest.ticks}`
  return `${entry.index} video ${entry.frames} of ${entry.header_frames ?? "-"}${times}${spaced}`
}

/** What a decode says of a fixture's streams under a build, each in a line. */
function said(name: string, build: RecordedBuild): string[] {
  const kind = PICTURES[name.slice(name.lastIndexOf(".") + 1)]
  const ofPicture = kind !== undefined && isPicture(kind)
  return countedOf(name, build)
    .map((counted) => decodedOf(counted, ofPicture))
    .map(brief)
}

/** The fixtures of which both builds give the same. */
const ALIKE: readonly (readonly [name: string, streams: readonly string[]])[] = [
  ["alpha-lossy.webp", ["0 video 1 of - 0..0/25"]],
  ["alpha.webp", ["0 video 1 of - 0..0/25"]],
  ["animated-alpha.webp", ["0 video 0 of -"]],
  ["animated-lossless.webp", ["0 video 0 of -"]],
  ["animated.gif", ["0 video 5 of - 0..80/100 even"]],
  ["animated.png", ["0 video 3 of - 0..20000/100000 even"]],
  ["animated.webp", ["0 video 0 of -"]],
  ["clear.gif", ["0 video 2 of - 0..20/100 even"]],
  ["clip.mkv", ["0 video 10 of - 0..900/1000 even", "1 audio 2000 0..1999/8000"]],
  ["clip.mov", ["0 video 10 of 10 0..9216/10240 even", "1 audio 2000 0..1999/8000"]],
  ["clip.webm", ["0 video 10 of - 0..900/1000 even", "1 audio 24000 0..23999/48000"]],
  ["cover.mp3", ["0 audio 22050 1105..23154/44100", "1 video 1 of - 0..0/90000"]],
  ["cut.mp4", ["0 video 9 of 30 0..11264/10240 uneven 1024-4096"]],
  ["damaged.mp4", ["0 video 29 of 30 0..29696/10240 uneven 1024-2048"]],
  ["fallback.png", ["0 video 1 of - 0..0/100000"]],
  ["fragments.mp4", ["0 video 10 of - 2048..11264/10240 even", "1 audio 23552 0..31347/44100"]],
  ["gray16.png", ["0 video 1 of - 0..0/25"]],
  ["graya16.png", ["0 video 1 of - 0..0/25"]],
  ["icons.ico", ["0 video 1 of - 0..0/90000", "1 video 1 of - 0..0/90000"]],
  ["interlaced.mp4", ["0 video 10 of 10 0..9216/10240 even"]],
  ["interlaced.png", ["0 video 1 of - 0..0/25"]],
  ["late.mkv", ["0 video 10 of - 10000..10900/1000 even", "1 audio 2000 80000..81999/8000"]],
  ["lossless.webp", ["0 video 1 of - 0..0/25"]],
  ["mirrored-turned-180.mp4", ["0 video 10 of 10 0..9216/10240 even"]],
  ["mirrored-turned-270.mp4", ["0 video 10 of 10 0..9216/10240 even"]],
  ["mirrored-turned-90.mp4", ["0 video 10 of 10 0..9216/10240 even"]],
  ["mirrored.mp4", ["0 video 10 of 10 0..9216/10240 even"]],
  ["ntsc.mp4", ["0 video 15 of 15 0..14014/30000 even"]],
  ["palette-trns.png", ["0 video 1 of - 0..0/25"]],
  ["palette.png", ["0 video 1 of - 0..0/25"]],
  ["rgb-trns.png", ["0 video 1 of - 0..0/25"]],
  ["rgb.png", ["0 video 1 of - 0..0/25"]],
  ["silent.mp4", ["0 video 10 of 10 0..9216/10240 even"]],
  ["still-444.jpg", ["0 video 1 of - 0..0/25"]],
  ["still.gif", ["0 video 1 of - 0..0/100"]],
  ["still.jpg", ["0 video 1 of - 0..0/25"]],
  ["still.png", ["0 video 1 of - 0..0/25"]],
  ["still.webp", ["0 video 1 of - 0..0/25"]],
  ["subtitled.mkv", ["0 video 10 of - 3..903/1000 even", "1 audio 22080 132..22211/44100"]],
  ["tagged.mp4", ["0 video 10 of 10 0..9216/10240 even"]],
  ["tilted.mp4", ["0 video 10 of 10 0..9216/10240 even"]],
  ["tone-24.flac", ["0 audio 2000 0..1999/8000"]],
  ["tone-24.wav", ["0 audio 2000 0..1999/8000"]],
  ["tone-bare.mp3", ["0 audio 24192 0..24191/44100"]],
  ["tone-piped.mkv", ["0 audio 2000 0..1999/8000"]],
  ["tone-piped.wav", ["0 audio 2000 0..1999/8000"]],
  ["tone-rf64.wav", ["0 audio 2000 0..1999/8000"]],
  ["tone-six.wav", ["0 audio 400 0..399/8000"]],
  ["tone.aac", ["0 audio 23552 0..23551/44100"]],
  ["tone.flac", ["0 audio 2000 0..1999/8000"]],
  ["tone.mp3", ["0 audio 22050 1105..23154/44100"]],
  ["tone.wav", ["0 audio 2000 0..1999/8000"]],
  ["turned-180.mp4", ["0 video 10 of 10 0..9216/10240 even"]],
  ["turned-270.mp4", ["0 video 10 of 10 0..9216/10240 even"]],
  ["turned-90.mp4", ["0 video 10 of 10 0..9216/10240 even"]],
  ["uneven.mkv", ["0 video 11 of - 0..1800/1000 uneven 100-300"]],
  ["uneven.mp4", ["0 video 11 of 11 0..18432/10240 uneven 1024-3072"]],
  ["wide-samples.mp4", ["0 video 10 of 10 0..9216/10240 even"]],
]

/**
 * The fixtures of which the two give another count or another time: how many samples an AAC stream in an MP4
 * ends with, and where a Vorbis stream in Ogg starts and ends.
 */
const APART: readonly (readonly [name: string, oldest: readonly string[], newest: readonly string[]])[] = [
  [
    "clip.mp4",
    ["0 video 10 of 10 0..9216/10240 even", "1 audio 22528 0..22527/44100"],
    ["0 video 10 of 10 0..9216/10240 even", "1 audio 22050 0..22049/44100"],
  ],
  ["sound.m4a", ["0 audio 22528 0..22527/44100"], ["0 audio 22050 0..22049/44100"]],
  [
    "subtitled.mp4",
    ["0 video 10 of 10 0..9216/10240 even", "1 audio 22528 0..22527/44100"],
    ["0 video 10 of 10 0..9216/10240 even", "1 audio 22050 0..22049/44100"],
  ],
  ["tone.ogg", ["0 audio 22080 128..22207/44100"], ["0 audio 21922 0..21921/44100"]],
  [
    "two-of-each.mp4",
    [
      "0 video 10 of 10 0..9216/10240 even",
      "1 video 5 of 5 0..8192/10240 even",
      "2 audio 22528 0..22527/44100",
      "3 audio 11264 0..11263/22050",
    ],
    [
      "0 video 10 of 10 0..9216/10240 even",
      "1 video 5 of 5 0..8192/10240 even",
      "2 audio 22050 0..22049/44100",
      "3 audio 11025 0..11024/22050",
    ],
  ],
]

describe("a decode of every fixture", () => {
  test("counts the same under the oldest build and under the newest, for most of them", () => {
    for (const [name, streams] of ALIKE) {
      expect([name, OLDEST, said(name, OLDEST)]).toEqual([name, OLDEST, [...streams]])
      expect([name, NEWEST, said(name, NEWEST)]).toEqual([name, NEWEST, [...streams]])
    }
  })

  test("counts what each build decoded, where the two decode a sound differently", () => {
    for (const [name, oldest, newest] of APART) {
      expect([name, said(name, OLDEST), said(name, NEWEST)]).toEqual([name, [...oldest], [...newest]])
    }
  })

  test("leaves out no recording, and names none that is not there", () => {
    const named = [...ALIKE, ...APART].map(([name]) => name).sort()
    expect(new Set(named).size).toBe(named.length)
    for (const build of [OLDEST, NEWEST] as const) {
      const recorded = readdirSync(fileURLToPath(new URL(`../fixtures/ffmpeg/${build}/`, import.meta.url)))
        .filter((file) => file.endsWith(RECORDING))
        .map((file) => file.slice(0, -RECORDING.length))
      expect([build, recorded.sort()]).toEqual([build, named])
    }
  })

  test("takes the lines of every decoding that ended well for whole, and of none that failed", () => {
    for (const build of [OLDEST, NEWEST] as const) {
      for (const [name] of [...ALIKE, ...APART]) {
        const lines = countLines(streamsOf(name, build).length, 1_048_576)
        void lines.sink.take(new TextEncoder().encode(decoding(build, name)))
        expect([build, name, lines.whole()]).toEqual([build, name, !FAILED.includes(name)])
      }
    }
  })
})
