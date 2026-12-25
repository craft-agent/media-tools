import { ToolError } from "../../errors"
import { MAX_SAMPLE_MAGNITUDE, refuseLongWritten } from "../../samples/limits"
import type { ChannelName } from "../layouts"
import { channelCount, framesOf, refuseLargeMade, roomFor, type Sound } from "./sound"

/** The matrices a change of channels can go by. */
export const MATRICES = ["mean", "copy", "bs775_stereo", "bs775_mono"] as const

/** One of {@link MATRICES}. */
export type Matrix = (typeof MATRICES)[number]

/** A coefficient as ITU-R BS.775-4 prints it in its table of downward mixing (Annex 4, Table 2). */
const PRINTED_ROOT_HALF = 0.7071

/** The other coefficient ITU-R BS.775-4 prints in its table of downward mixing (Annex 4, Table 2). */
const PRINTED_HALF = 0.5

/** How one frame of the sound becomes one frame of the result, which starts at `to` in `output`. */
type Mix = (input: Float64Array, from: number, output: Float64Array, to: number) => void

/** A change of channels as it goes for one sound: the names of the channels it makes, and how it makes a frame. */
type Change = { names: readonly ChannelName[]; mix: Mix }

/** Where each channel of the 3/2 layout stands in a frame. */
type Surround = { left: number; right: number; centre: number; leftSurround: number; rightSurround: number }

/** Where the channels of the 3/2 layout stand, where the names are that layout's and no others. */
function surroundOf(names: readonly ChannelName[] | undefined): Surround | undefined {
  if (names === undefined) return undefined
  const [leftSurround, rightSurround]: [ChannelName, ChannelName] = names.includes("BL") ? ["BL", "BR"] : ["SL", "SR"]
  const needed: ChannelName[] = ["FL", "FR", "FC", leftSurround, rightSurround]
  const allowed = names.includes("LFE") ? [...needed, "LFE" as const] : needed
  if (names.length !== allowed.length || !allowed.every((name) => names.includes(name))) return undefined
  return {
    left: names.indexOf("FL"),
    right: names.indexOf("FR"),
    centre: names.indexOf("FC"),
    leftSurround: names.indexOf(leftSurround),
    rightSurround: names.indexOf(rightSurround),
  }
}

/** The change a matrix makes of a sound, or none where the sound has other channels than it takes. */
function changeOf({ channels, names }: Sound, matrix: Matrix): Change | undefined {
  if (matrix === "mean") {
    if (channels !== 2) return undefined
    return {
      names: ["FC"],
      mix: (input, from, output, to) => {
        output[to] = (input[from]! + input[from + 1]!) / 2
      },
    }
  }
  if (matrix === "copy") {
    if (channels !== 1) return undefined
    return {
      names: ["FL", "FR"],
      mix: (input, from, output, to) => {
        output[to] = input[from]!
        output[to + 1] = input[from]!
      },
    }
  }
  const places = surroundOf(names)
  if (places === undefined) return undefined
  const { left, right, centre, leftSurround, rightSurround } = places
  if (matrix === "bs775_stereo") {
    return {
      names: ["FL", "FR"],
      mix: (input, from, output, to) => {
        output[to] =
          input[from + left]! +
          PRINTED_ROOT_HALF * input[from + centre]! +
          PRINTED_ROOT_HALF * input[from + leftSurround]!
        output[to + 1] =
          input[from + right]! +
          PRINTED_ROOT_HALF * input[from + centre]! +
          PRINTED_ROOT_HALF * input[from + rightSurround]!
      },
    }
  }
  return {
    names: ["FC"],
    mix: (input, from, output, to) => {
      output[to] =
        PRINTED_ROOT_HALF * input[from + left]! +
        PRINTED_ROOT_HALF * input[from + right]! +
        input[from + centre]! +
        PRINTED_HALF * input[from + leftSurround]! +
        PRINTED_HALF * input[from + rightSurround]!
    },
  }
}

/** The channels the matrices of BS.775 take, as their refusals say them. */
const SURROUND_TAKEN =
  "a left, a right and a centre channel and one pair of surrounds, with or without a channel of low frequencies"

/** What each matrix takes and makes, as its refusal says it. */
const TAKES: Record<Matrix, string> = {
  mean: "makes one channel of two",
  copy: "makes two channels of one",
  bs775_stereo: `makes two channels of ${SURROUND_TAKEN}`,
  bs775_mono: `makes one channel of ${SURROUND_TAKEN}`,
}

/** The refusal of a sound that has other channels than a matrix takes, naming what it has. */
function refusalOf({ channels, names }: Sound, matrix: Matrix): ToolError {
  const named = names === undefined ? ", which it does not name" : `: ${names.join(", ")}`
  const message = `The matrix ${matrix} ${TAKES[matrix]}, and the sound has ${channelCount(channels)}${named}.`
  const details = { channels, ...(names === undefined ? {} : { channel_names: [...names] }) }
  return new ToolError("invalid_argument", message, { details })
}

/**
 * The sound with its channels changed by a matrix, at the rate it had and with the channels it makes named. A sound
 * of other channels than the matrix takes is refused, so is a result too long to write, before anything is made,
 * and so is a sum past the magnitude a sound holds.
 */
export function matrixed(sound: Sound, matrix: Matrix): Sound {
  if (!MATRICES.includes(matrix)) {
    throw new ToolError("internal_error", "A change of channels goes by one of the matrices the conventions list.")
  }
  const change = changeOf(sound, matrix)
  if (change === undefined) throw refusalOf(sound, matrix)
  const { names, mix } = change
  const frames = framesOf(sound)
  const channels = names.length
  refuseLongWritten(frames * channels)
  const samples = roomFor(frames * channels)
  for (let frame = 0; frame < frames; frame++) {
    const to = frame * channels
    mix(sound.samples, frame * sound.channels, samples, to)
    for (let channel = 0; channel < channels; channel++) {
      if (!(Math.abs(samples[to + channel]!) <= MAX_SAMPLE_MAGNITUDE)) refuseLargeMade(frame, channel)
    }
  }
  return { rate: sound.rate, channels, names, samples }
}
