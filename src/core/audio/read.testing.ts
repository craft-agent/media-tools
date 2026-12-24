import { readFileSync } from "node:fs"
import { bytesOf, le, putBytes } from "../file/file.testing"
import { contextOf, fakeBuild, type Place } from "../programs/programs.testing"
import { auOf, chunk, floatBytes, format, wav } from "../samples/samples.testing"
import type { Geometry } from "../samples/sound"
import { invoke, type ToolContext } from "../tool"
import { audioRead } from "./read"
import type { AudioReadOutput } from "./schemas"

/** The build the fakes answer as: the newest recorded one, which reads every kind of sound. */
const FAKE_AUDIO_BUILD = "ffmpeg-9.1"

/** Reads a file through the tool, as an entry point does. */
export function read(
  place: Place,
  args: Record<string, unknown>,
  ctx: ToolContext = contextOf(place),
): Promise<AudioReadOutput> {
  return invoke(audioRead, { method: "measure", ...args }, ctx)
}

/** What the tool refuses a call with. */
export function refusal(place: Place, args: Record<string, unknown>, ctx?: ToolContext): Promise<unknown> {
  return read(place, args, ctx).catch((error: unknown) => error)
}

/** The bytes of a WAV fixture of `fixtures/`, which the README there describes. */
function audioFixture(name: string): Uint8Array {
  return new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)))
}

/** Puts a WAV fixture into the working directory of a place, and gives its path. */
export function putFixture(place: Place, name: string): string {
  return putBytes(place, name, audioFixture(name))
}

/** How the samples of a WAV built in a test are stored. */
type BuiltWav = {
  rate?: number
  channels?: number
  /** Whole numbers of 16 bits unless given; 32 bits of floating point with `floating`. */
  floating?: true
  /** The mask of a `fmt ` chunk that names its channels. */
  mask?: number
}

/** The bytes that follow the number of a coding in the identifier of a `fmt ` chunk that names its channels. */
const CODING_IDENTIFIER = [0, 0, 0, 0, 0x10, 0, 0x80, 0, 0, 0xaa, 0, 0x38, 0x9b, 0x71]

/** A sample as a WAV stores it: a whole number of 16 bits, or 32 bits of floating point. */
function sampleBytes(sample: number, floating: boolean): number[] {
  if (!floating) {
    const whole = Math.max(-32_768, Math.min(32_767, Math.floor(sample * 32_768 + 0.5)))
    return le(whole < 0 ? whole + 65_536 : whole, 2)
  }
  const bytes = new Uint8Array(4)
  new DataView(bytes.buffer).setFloat32(0, sample, true)
  return [...bytes]
}

/** A WAV of these samples, the channels of a frame one after another, as numbers where full scale is 1. */
export function wavOf(samples: ArrayLike<number>, how: BuiltWav = {}): Uint8Array {
  const { rate = 8000, channels = 1, floating, mask } = how
  const bits = floating ? 32 : 16
  const coding = floating ? 3 : 1
  const align = (channels * bits) / 8
  const head = (tag: number) =>
    bytesOf(le(tag, 2), le(channels, 2), le(rate, 4), le(rate * align, 4), le(align, 2), le(bits, 2))
  let fmt: Uint8Array
  if (mask !== undefined) {
    fmt = chunk("fmt ", bytesOf(head(0xfffe), le(22, 2), le(bits, 2), le(mask, 4), le(coding, 2), CODING_IDENTIFIER))
  } else fmt = floating ? chunk("fmt ", head(coding)) : format(channels, rate, bits)
  const data = Array.from(samples).flatMap((sample) => sampleBytes(sample, floating === true))
  return wav(fmt, chunk("data", data))
}

/** Puts a WAV of these samples into the working directory of a place, and gives its path. */
export function putWav(place: Place, samples: ArrayLike<number>, how?: BuiltWav, name = "built.wav"): string {
  return putBytes(place, name, wavOf(samples, how))
}

/** The bytes a FLAC starts with, from which its kind is told: a fake program answers for what follows. */
const FLAC_HEAD = bytesOf("fLaC", [0x80, 0, 0, 34], new Array<number>(34).fill(0))

/** Puts a file that is told as a FLAC into the working directory of a place, and gives its path. */
export function putFlac(place: Place, name = "sound.flac"): string {
  return putBytes(place, name, FLAC_HEAD)
}

/** A sound stream as ffprobe prints one. */
export function soundSection(index: number, values: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    index,
    codec_type: "audio",
    codec_name: "flac",
    sample_rate: "8000",
    channels: 1,
    channel_layout: "mono",
    bits_per_sample: 0,
    bits_per_raw_sample: "16",
    ...values,
  }
}

/** A video stream as ffprobe prints one. */
export function videoSection(index: number): Record<string, unknown> {
  return { index, codec_type: "video", codec_name: "h264", width: 16, height: 16 }
}

/**
 * Puts a fake ffprobe into a place that prints `printed` for a file: the streams of a sound, given as they are
 * or as the whole of what is printed, or a line of shell.
 */
export function fakeProbe(place: Place, printed: Record<string, unknown>[] | string = [soundSection(0)]): void {
  const run =
    typeof printed === "string"
      ? printed
      : `/bin/cat "${putBytes(place, "probed.json", JSON.stringify({ streams: printed, format: {} }))}"`
  fakeBuild(place.bin, "ffprobe", FAKE_AUDIO_BUILD, run)
}

/** The line of shell by which a fake ffmpeg writes these samples, with the header that says their geometry. */
export function writes(place: Place, samples: readonly number[], geometry: Geometry, name = "written.au"): string {
  return `/bin/cat "${putBytes(place, name, auOf(geometry, floatBytes(samples)))}"`
}

/** Puts a fake ffmpeg into a place that writes these samples, or does `run`, a line of shell. */
export function fakeFfmpeg(place: Place, run: string): void {
  fakeBuild(place.bin, "ffmpeg", FAKE_AUDIO_BUILD, run)
}
