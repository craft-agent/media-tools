/** The channels a layout can name, by the names ffmpeg gives them. */
export const CHANNEL_NAMES = [
  "FL",
  "FR",
  "FC",
  "LFE",
  "BL",
  "BR",
  "FLC",
  "FRC",
  "BC",
  "SL",
  "SR",
  "TC",
  "TFL",
  "TFC",
  "TFR",
  "TBL",
  "TBC",
  "TBR",
  "DL",
  "DR",
  "BIL",
  "BIR",
] as const

/** One of {@link CHANNEL_NAMES}. */
export type ChannelName = (typeof CHANNEL_NAMES)[number]

/** The weight BS.1770-5 gives a surround channel. */
export const SURROUND_WEIGHT = 1.41

/** The most channels of a sound that names no layout which are still weighed, each by 1. */
const MAX_UNNAMED_CHANNELS = 2

/** The channels a WAV's mask names, from its lowest bit: the first 18 of the names, a higher bit naming none. */
const MASK_CHANNELS: readonly ChannelName[] = CHANNEL_NAMES.slice(0, 18)

/** The bits of a mask. */
const MASK_BITS = 32

/**
 * The layouts of at most 8 channels that the builds from FFmpeg 4.4 to 9.1 list with `-layouts`, each with its
 * channels in the order of a decoded stream. FFmpeg 6.1 and 7.1 name `5.1.2` the channels that 8.0 and later call
 * `5.1.2(back)`; the two differ in the name of one pair, which is weighed the same either way.
 */
const LAYOUTS: ReadonlyMap<string, readonly ChannelName[]> = new Map(
  Object.entries({
    mono: ["FC"],
    stereo: ["FL", "FR"],
    "2.1": ["FL", "FR", "LFE"],
    "3.0": ["FL", "FR", "FC"],
    "3.0(back)": ["FL", "FR", "BC"],
    "4.0": ["FL", "FR", "FC", "BC"],
    quad: ["FL", "FR", "BL", "BR"],
    "quad(side)": ["FL", "FR", "SL", "SR"],
    "3.1": ["FL", "FR", "FC", "LFE"],
    "5.0": ["FL", "FR", "FC", "BL", "BR"],
    "5.0(side)": ["FL", "FR", "FC", "SL", "SR"],
    "4.1": ["FL", "FR", "FC", "LFE", "BC"],
    "5.1": ["FL", "FR", "FC", "LFE", "BL", "BR"],
    "5.1(side)": ["FL", "FR", "FC", "LFE", "SL", "SR"],
    "6.0": ["FL", "FR", "FC", "BC", "SL", "SR"],
    "6.0(front)": ["FL", "FR", "FLC", "FRC", "SL", "SR"],
    "3.1.2": ["FL", "FR", "FC", "LFE", "TFL", "TFR"],
    hexagonal: ["FL", "FR", "FC", "BL", "BR", "BC"],
    "6.1": ["FL", "FR", "FC", "LFE", "BC", "SL", "SR"],
    "6.1(back)": ["FL", "FR", "FC", "LFE", "BL", "BR", "BC"],
    "6.1(front)": ["FL", "FR", "LFE", "FLC", "FRC", "SL", "SR"],
    "7.0": ["FL", "FR", "FC", "BL", "BR", "SL", "SR"],
    "7.0(front)": ["FL", "FR", "FC", "FLC", "FRC", "SL", "SR"],
    "7.1": ["FL", "FR", "FC", "LFE", "BL", "BR", "SL", "SR"],
    "7.1(wide)": ["FL", "FR", "FC", "LFE", "BL", "BR", "FLC", "FRC"],
    "7.1(wide-side)": ["FL", "FR", "FC", "LFE", "FLC", "FRC", "SL", "SR"],
    "5.1.2": ["FL", "FR", "FC", "LFE", "SL", "SR", "TFL", "TFR"],
    "5.1.2(back)": ["FL", "FR", "FC", "LFE", "BL", "BR", "TFL", "TFR"],
    octagonal: ["FL", "FR", "FC", "BL", "BR", "BC", "SL", "SR"],
    cube: ["FL", "FR", "BL", "BR", "TFL", "TFR", "TBL", "TBR"],
    downmix: ["DL", "DR"],
    binaural: ["BIL", "BIR"],
  } satisfies Record<string, readonly ChannelName[]>),
)

/** The channels of a layout, by the word ffprobe names it with; none for a word the package does not know. */
export function channelsOfLayout(word: string): readonly ChannelName[] | undefined {
  return LAYOUTS.get(word)
}

/** The channels the mask of a WAV's header names, the lowest bit first; none where the bits are not as many as the channels, or one of them names no channel. */
export function channelsOfMask(mask: number, channels: number): readonly ChannelName[] | undefined {
  const names: ChannelName[] = []
  for (let bit = 0; bit < MASK_BITS; bit++) {
    if (((mask >>> bit) & 1) === 0) continue
    const name = MASK_CHANNELS[bit]
    if (name === undefined) return undefined
    names.push(name)
  }
  return names.length === channels ? names : undefined
}

/**
 * The mask a WAV's header gives the channels a sound names, the bit of each: 0 where the sound names none, names
 * one a mask has no bit for, or names them in another order than a mask counts them. A mask of 0 says nothing of
 * the channels.
 */
export function maskOfChannels(names: readonly ChannelName[] | undefined): number {
  let mask = 0
  let last = -1
  for (const name of names ?? []) {
    // A name with no bit has the place -1, which rises above none.
    const place = MASK_CHANNELS.indexOf(name)
    if (place <= last) return 0
    mask |= 1 << place
    last = place
  }
  return mask
}

/** The word of the layout that holds exactly these channels in this order, where it is one of the table's. */
export function layoutOfChannels(names: readonly ChannelName[]): string | undefined {
  for (const [word, channels] of LAYOUTS) {
    if (channels.length === names.length && channels.every((channel, index) => channel === names[index])) return word
  }
  return undefined
}

/** The weight of each channel for the loudness, in the same order. */
export function weightsOf(names: readonly ChannelName[]): number[] {
  // BS.1770-5 weighs 1.41 a channel that stands 60 to 120 degrees to the side at ear height, and 1 any other. The
  // two surrounds of a 3/2 programme go by the names of the back pair in `5.1` and of the side pair in `5.1(side)`,
  // and in `7.1` the side pair stands at 90 degrees and the back pair at 135.
  const sides = names.includes("SL") || names.includes("SR")
  return names.map((name) => {
    // A channel that carries low frequencies alone is left out.
    if (name === "LFE") return 0
    if (name === "SL" || name === "SR") return SURROUND_WEIGHT
    if (name === "BL" || name === "BR") return sides ? 1 : SURROUND_WEIGHT
    return 1
  })
}

/** The weights of a sound whose layout nothing names: 1 for each of one or two channels, and none for more. */
export function unnamedWeights(channels: number): number[] | undefined {
  return channels <= MAX_UNNAMED_CHANNELS ? new Array<number>(channels).fill(1) : undefined
}

/**
 * The weight of each channel of a sound for the loudness, as a read weighs them: by the names where it names its
 * channels, and as those of a stream that names none otherwise; none where they are not told apart.
 */
export function weightsOfSound(names: readonly ChannelName[] | undefined, channels: number): number[] | undefined {
  return names === undefined ? unnamedWeights(channels) : weightsOf(names)
}
