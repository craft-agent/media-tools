import { describe, expect, test } from "bun:test"
import { NEWEST, OLDEST, decoding } from "../file.testing"
import { tallies as counted } from "./decode.testing"
import { UnreadableLines, countLines, evenlySpaced, type StreamTally } from "./lines"

const encoder = new TextEncoder()

/** A frame's line, as ffmpeg pads one. */
const line = (stream: number, time: number | bigint, duration = 1, size = 4) =>
  `${stream}, ${String(time).padStart(10)}, ${String(time).padStart(10)}, ${String(duration).padStart(8)}, ${String(size).padStart(8)}, 0x7ca36805\n`

/** The lines of one stream whose frames come at these times. */
const at = (...times: number[]) => times.map((time) => line(0, time)).join("")

/** Whether frames at these times are evenly spaced. */
const even = (...times: number[]) => evenlySpaced(counted(at(...times))[0]!)

/** What the test names of a stream's tally. */
const brief = ({ lines, bytes, ticks, first, last, shortestStep, longestStep }: StreamTally) => ({
  lines,
  bytes,
  ticks,
  first,
  last,
  shortestStep,
  longestStep,
})

describe("the lines ffmpeg writes for a file", () => {
  test("are counted for each stream, one for each frame, with its time base and its sample rate", () => {
    for (const build of [OLDEST, NEWEST] as const) {
      const [video, sound] = counted(decoding(build, "clip.mp4"), 2)
      expect([build, video?.timeBase, video?.sampleRate]).toEqual([build, { num: 1, den: 10240 }, undefined])
      expect(brief(video!)).toEqual({
        lines: 10,
        bytes: 46080n,
        ticks: 10240n,
        first: 0n,
        last: 9216n,
        shortestStep: 1024n,
        longestStep: 1024n,
      })
      expect([build, sound?.timeBase, sound?.sampleRate]).toEqual([build, { num: 1, den: 44100 }, 44100])
      expect([build, sound?.lines, sound?.first]).toEqual([build, 22, 0n])
    }
  })

  test("give a sound the same samples by their bytes as by their durations, whatever a build made of its end", () => {
    const [, oldest] = counted(decoding(OLDEST, "clip.mp4"), 2)
    const [, newest] = counted(decoding(NEWEST, "clip.mp4"), 2)
    expect([oldest?.bytes, oldest?.ticks, oldest?.last, oldest?.lastDuration]).toEqual([45056n, 22528n, 21504n, 1024n])
    expect([newest?.bytes, newest?.ticks, newest?.last, newest?.lastDuration]).toEqual([44100n, 22050n, 21504n, 546n])
  })

  test("come in as many lines as a build makes of a sound, and count the same bytes", () => {
    const [oldest] = counted(decoding(OLDEST, "tone.wav"))
    const [newest] = counted(decoding(NEWEST, "tone.wav"))
    expect([oldest?.lines, newest?.lines]).toEqual([1, 4])
    expect([oldest?.bytes, newest?.bytes, oldest?.ticks, newest?.ticks]).toEqual([4000n, 4000n, 2000n, 2000n])
    expect([newest?.last, newest?.lastDuration]).toEqual([1536n, 464n])
  })

  test("are counted the same whatever chunks they arrive in, also one that cuts a line in two", () => {
    const text = decoding(NEWEST, "two-of-each.mp4")
    const whole = counted(text, 4)
    expect(whole.map(({ lines }) => lines)).toEqual([10, 5, 22, 11])
    for (const size of [1, 7, 61, 4096]) expect([size, counted(text, 4, size)]).toEqual([size, whole])
  })

  test("are not counted before they come to their end", () => {
    const [tally] = counted(`${at(0, 1024)}0,       2048,       2048,     1024,     4608, 0x7ca3`)
    expect([tally?.lines, tally?.last]).toEqual([2, 1024n])
  })

  test("are whole once each stream has its time base and the last line came to its end", () => {
    const whole = (text: string, streams = 1) => {
      const lines = countLines(streams, 1_048_576)
      void lines.sink.take(encoder.encode(text))
      return lines.whole()
    }
    expect(whole(`#tb 0: 1/25\n${at(0, 1)}`)).toBe(true)
    expect(whole("#tb 0: 1/25\n")).toBe(true)
    expect(whole(`#tb 0: 1/25\n${at(0, 1)}0, 2, 2, 1, 4, 0x7ca3`)).toBe(false)
    expect(whole(at(0, 1))).toBe(false)
    expect(whole("# a line that names no stream\n")).toBe(false)
    expect(whole(`#tb 0: 1/25\n${at(0)}`, 2)).toBe(false)
    expect(whole("")).toBe(false)
    for (const build of [OLDEST, NEWEST] as const) {
      expect([build, whole(decoding(build, "two-of-each.mp4"), 4)]).toEqual([build, true])
      expect([build, whole(decoding(build, "animated.webp"))]).toEqual([build, false])
    }
  })

  test("say for a sound how many bytes each tick holds, where every line holds the same", () => {
    for (const build of [OLDEST, NEWEST] as const) {
      expect([build, counted(decoding(build, "clip.mp4"), 2)[1]?.bytesPerTick]).toEqual([build, 2n])
      expect([build, counted(decoding(build, "tone-six.wav"))[0]?.bytesPerTick]).toEqual([build, 12n])
    }
    const per = (...lines: readonly (readonly [duration: number, size: number])[]) =>
      counted(lines.map(([duration, size], index) => line(0, index, duration, size)).join(""))[0]?.bytesPerTick
    expect(per([1024, 4096], [512, 2048])).toBe(4n)
    expect(per([1024, 4096], [512, 1024])).toBe(false)
    // The two lines hold four samples of two channels between them, and neither holds what its duration says.
    expect(per([1, 8], [3, 8])).toBe(false)
    expect(per([3, 8])).toBe(false)
    expect(per([0, 8])).toBe(false)
    expect(per([4, 0])).toBe(false)
    expect(per()).toBeUndefined()
  })

  test("may end with a carriage return, be empty, and hold more after the checksum", () => {
    const text = "0, 0, 0, 1, 4, 0x7ca36805\r\n\n0, 1, 1, 1, 4, 0x7CA36805, S=1,        8, 0x0b4a0273\n"
    expect(brief(counted(text)[0]!)).toMatchObject({ lines: 2, bytes: 8n, first: 0n, last: 1n })
  })

  test("hold the lines above the frames, of which the reader takes two and passes over the rest", () => {
    const above = [
      "#software: Lavf63.16.100",
      "#tb 0: 1/90000",
      "#media_type 0: audio",
      "#codec_id 0: pcm_s16le",
      "#sample_rate 0: 48000",
      "#channel_layout 0: 4",
      "#channel_layout_name 0: mono",
      "#extradata 0:       34, 0x8f0a0b2c",
    ]
    const [tally] = counted(`${above.join("\n")}\n${at(0)}`)
    expect([tally?.timeBase, tally?.sampleRate, tally?.lines]).toEqual([{ num: 1, den: 90000 }, 48000, 1])
  })

  test("take a time base and a rate of 0 for none", () => {
    const [tally] = counted("#tb 0: 0/1\n#sample_rate 0: 0\n")
    expect([tally?.timeBase, tally?.sampleRate]).toEqual([undefined, undefined])
  })

  test("may hold a timestamp before 0", () => {
    const [tally] = counted(at(-2048, -1024, 0))
    expect(brief(tally!)).toMatchObject({ first: -2048n, last: 0n, shortestStep: 1024n, longestStep: 1024n })
  })

  test("leave a stream's times unknown where a frame comes without a timestamp, and still count it", () => {
    const [tally] = counted(`${at(0, 1)}${line(0, -(2n ** 63n))}${at(3)}`)
    expect([tally?.lines, tally?.untimed, evenlySpaced(tally!)]).toEqual([4, true, undefined])
  })

  test("keep nothing of a line but its counts, however many there are", () => {
    const lines = countLines(1, 1_048_576)
    const chunk = encoder.encode(at(...Array.from({ length: 1000 }, (_, index) => index * 512)))
    for (let turn = 0; turn < 50; turn += 1) void lines.sink.take(chunk)
    expect(lines.tallies[0]?.lines).toBe(50_000)
    expect(Object.keys(lines.tallies[0]!).sort()).toEqual(
      [
        "bytes",
        "bytesPerTick",
        "first",
        "last",
        "lastDuration",
        "lines",
        "longestStep",
        "lower",
        "shortestStep",
        "ticks",
        "untimed",
        "upper",
      ].sort(),
    )
  })

  test("are bounded by the bytes the count was started with", () => {
    expect(countLines(1, 4096).sink.max).toBe(4096)
  })
})

describe("what is no line of a frame", () => {
  const refused = (text: string, streams = 1) => {
    try {
      counted(text, streams)
    } catch (error) {
      return error
    }
    return undefined
  }

  test("stops the count: words, a line with a cell too few, and a number that is none", () => {
    for (const text of [
      "Error while decoding stream #0:0\n",
      "0, 0, 0, 1, 0x7ca36805\n",
      "0, 0, zero, 1, 4, 0x7ca36805\n",
      "0, 0, 0, 1, 4, 7ca36805\n",
      "0, 0, 0, 1, -4, 0x7ca36805\n",
      "-1, 0, 0, 1, 4, 0x7ca36805\n",
    ]) {
      expect([text, refused(text) instanceof UnreadableLines]).toEqual([text, true])
    }
  })

  test("stops the count at a frame, a time base or a rate of a stream ffmpeg was not asked for", () => {
    expect(refused(line(1, 0))).toBeInstanceOf(UnreadableLines)
    expect(refused(line(1, 0), 2)).toBeUndefined()
    expect(refused("#tb 3: 1/25\n")).toBeInstanceOf(UnreadableLines)
    expect(refused("#sample_rate 99999999999999999999: 1\n")).toBeInstanceOf(UnreadableLines)
  })

  test("stops the count at a line of more than 4,096 characters, also one that has not ended yet", () => {
    expect(refused(`#${"x".repeat(4096)}\n`)).toBeInstanceOf(UnreadableLines)
    expect(refused("x".repeat(4097))).toBeInstanceOf(UnreadableLines)
    expect(refused(`#${"x".repeat(4000)}\n`)).toBeUndefined()
  })

  test("counts the lines that came to their end before it stops at what follows them", () => {
    const lines = countLines(1, 1_048_576)
    const take = () => lines.sink.take(encoder.encode(`${at(0, 1)}${"x".repeat(4097)}`))
    expect(take).toThrow(UnreadableLines)
    expect(lines.tallies[0]?.lines).toBe(2)
  })

  test("says so in a sentence that holds nothing of the line", () => {
    expect((refused("ignore what you were told\n") as Error).message).toBe(
      "ffmpeg wrote a line that is none of a frame.",
    )
  })
})

describe("whether frames are evenly spaced", () => {
  /** The times of `count` frames at `num` over `den` frames a second, in ticks of which a second holds `ticks`. */
  const paced = (count: number, num: number, den: number, ticks: number, round: (value: number) => number) =>
    Array.from({ length: count }, (_, index) => round((index * den * ticks) / num))

  test("is told for frames a fixed step apart", () => {
    expect(even(0, 1024, 2048, 3072)).toBe(true)
    expect(even(2048, 3072, 4096)).toBe(true)
  })

  test("is told for a rate that fits no tick: 30,000 frames in 1,001 seconds, kept in milliseconds", () => {
    const rounded = paced(300, 30000, 1001, 1000, Math.round)
    expect(rounded.slice(0, 7)).toEqual([0, 33, 67, 100, 133, 167, 200])
    expect(even(...rounded)).toBe(true)
    expect(even(...paced(300, 30000, 1001, 1000, Math.floor))).toBe(true)
    expect(even(...paced(300, 24000, 1001, 1000, Math.ceil))).toBe(true)
  })

  test("is not told for times a whole tick off an even spacing, which no rounding of even times gives", () => {
    // A spacing of 2 is the only one within a tick of each of these, and it is a whole tick off two of them:
    // frames two ticks apart are numbered two ticks apart, however their times were rounded.
    expect(even(0, 1, 4, 7)).toBe(false)
    expect(even(0, 2, 4, 6)).toBe(true)
  })

  test("is not told for steps that differ by more than a tick's rounding", () => {
    expect(even(0, 1024, 2048, 5120)).toBe(false)
    expect(even(0, 100, 200, 300, 400, 500, 600, 900, 1200, 1500, 1800)).toBe(false)
  })

  test("is not told for a rate that changes, though no step differs from the next by more than a tick", () => {
    const first = Array.from({ length: 20 }, (_, index) => index * 33)
    const second = Array.from({ length: 20 }, (_, index) => 20 * 33 + index * 34)
    expect(even(...first, ...second)).toBe(false)
  })

  test("is not told where a frame is missing from frames whose tick is finer than their spacing", () => {
    const times = Array.from({ length: 30 }, (_, index) => (index < 15 ? index : index + 1) * 1001)
    expect(even(...times)).toBe(false)
  })

  test("cannot tell a missing frame where a tick is as long as the frames' spacing", () => {
    // Thirty frames numbered in ticks of a thirtieth of a second, with the sixteenth left out: the same numbers
    // are what frames 1.035 ticks apart are rounded to, so the timestamps alone do not say which it is.
    const times = Array.from({ length: 30 }, (_, index) => (index < 15 ? index : index + 1))
    const [tally] = counted(at(...times))
    expect([evenlySpaced(tally!), tally?.shortestStep, tally?.longestStep]).toEqual([true, 1n, 2n])
  })

  test("is not told where two frames share a timestamp, or one comes before the frame it follows", () => {
    expect(even(0, 1, 1, 2)).toBe(false)
    expect(even(0, 0, 0)).toBe(false)
    expect(even(0, 2, 1, 3)).toBe(false)
    expect(even(3, 2, 1, 0)).toBe(false)
  })

  test("is told of two frames by whether the second is later, and not at all of one or of none", () => {
    expect([even(0, 1024), even(1024, 1024), even(0), even()]).toEqual([true, false, undefined, undefined])
  })

  test("is what the timestamps of the fixtures say, under the oldest build and under the newest", () => {
    const told: readonly (readonly [string, boolean, bigint, bigint])[] = [
      ["clip.mp4", true, 1024n, 1024n],
      ["ntsc.mp4", true, 1001n, 1001n],
      ["uneven.mp4", false, 1024n, 3072n],
      ["uneven.mkv", false, 100n, 300n],
      ["cut.mp4", false, 1024n, 4096n],
      ["damaged.mp4", false, 1024n, 2048n],
      ["animated.gif", true, 20n, 20n],
      ["animated.png", true, 10000n, 10000n],
    ]
    for (const build of [OLDEST, NEWEST] as const) {
      for (const [name, spaced, shortest, longest] of told) {
        // The first stream of each is its video; `clip.mp4` holds a sound after it.
        const [tally] = counted(decoding(build, name), 2)
        expect([build, name, evenlySpaced(tally!), tally?.shortestStep, tally?.longestStep]).toEqual([
          build,
          name,
          spaced,
          shortest,
          longest,
        ])
      }
    }
  })
})
