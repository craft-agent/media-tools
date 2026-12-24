import { z } from "zod"

/**
 * The shapes of what a read measured: which samples, their peaks and levels, their loudness and its range, the
 * samples at full scale and the silence.
 */

/** The method of the integrated loudness, as a result names it. */
export const LOUDNESS_METHOD = "itu_r_bs_1770_5"

/** The method of the loudness range, as a result names it. */
export const RANGE_METHOD = "ebu_tech_3342"

/** The most bits of a sample that a store of whole numbers is taken to have. */
export const MAX_WHOLE_BITS = 32

/** Why a value beside it is not given, by the value's name. */
export const absent = z
  .record(z.string(), z.string())
  .describe("Why a value beside it is not given, by the value's name. A value that is left out is never 0.")

/** Which samples were measured. */
export const samples = z
  .strictObject({
    decoded: z.int().min(1).describe("The samples the stream gives in each channel, counted as they were read."),
    start: z.int().min(0).describe("The first sample that was measured, counted from 0."),
    measured: z.int().min(1).describe("How many samples were measured, in each channel."),
    seconds: z.number().min(0).describe("How long they last, to the microsecond."),
    end_cut: z
      .literal(true)
      .optional()
      .describe("Present where the call's `end` lay past the last sample and was cut to it."),
  })
  .describe(
    "Which samples the numbers are of. Every number below is of these samples alone, measured as a sound of their own.",
  )

/** A sample peak. */
export const peak = z.strictObject({
  magnitude: z
    .number()
    .min(0)
    .describe(
      "The largest magnitude among the samples, where full scale is 1: exact, and not the peak of the sound between them.",
    ),
  level: z
    .number()
    .optional()
    .describe("That magnitude in dBFS, to two decimals, rounded up and never down: a peak is held against a ceiling."),
  absent: absent.optional(),
})

/** A true peak. */
export const truePeak = z.strictObject({
  level: z
    .number()
    .optional()
    .describe(
      "In dBTP, to two decimals, rounded up and never down: the larger of the sample peak and the largest value between the samples, by four times oversampling with the filter of ITU-R BS.1770-5, Annex 2. An estimate: another filter can read a fraction of a decibel off.",
    ),
  absent: absent.optional(),
})

/** An RMS level. */
export const rms = z.strictObject({
  level: z
    .number()
    .optional()
    .describe(
      "The level of the root of the mean square, in dBFS, to two decimals: a sine that reaches full scale reads -3.01.",
    ),
  absent: absent.optional(),
})

/** How many of the blocks or windows of a sound the gates left. */
const gate = (what: string) =>
  z.strictObject({
    whole: z.int().min(0).describe(`The ${what} the sound holds whole.`),
    above: z.int().min(0).describe("Of those, the ones past the gate at -70 LUFS."),
    kept: z.int().min(0).describe("Of those, the ones past the relative gate too."),
    relative_gate: z.number().optional().describe("The relative gate, in LUFS, to two decimals."),
  })

/** The integrated loudness. */
export const loudness = z
  .strictObject({
    method: z.literal(LOUDNESS_METHOD).describe("The integrated loudness of ITU-R BS.1770-5."),
    integrated: z.number().optional().describe("In LUFS, to two decimals."),
    k_weighting: z
      .enum(["printed", "transformed"])
      .optional()
      .describe(
        "The filters: those the Recommendation prints, at 48,000 samples a second, or the same analog prototype brought to the stream's rate.",
      ),
    weights: z
      .array(z.number())
      .optional()
      .describe("The weight of each channel, in the stream's order: 0 for one that is left out."),
    blocks: gate("blocks of 400 milliseconds, a tenth of a second apart,")
      .optional()
      .describe("A block is kept where its loudness is above both gates."),
    absent: absent.optional(),
  })
  .describe("How loud the sound is as a whole.")

/** The loudness range. */
export const loudnessRange = z
  .strictObject({
    method: z.literal(RANGE_METHOD).describe("The loudness range of EBU Tech 3342."),
    range: z.number().optional().describe("In LU, to two decimals: `high` less `low`, taken before either is rounded."),
    low: z
      .number()
      .optional()
      .describe("The level 10 percent of the kept windows lie at or under, in LUFS, to two decimals."),
    high: z.number().optional().describe("The level 95 percent of them lie at or under."),
    windows: gate("windows of 3 seconds, a tenth of a second apart,")
      .optional()
      .describe(
        "A window is kept where its loudness is at or above both gates; the relative one lies 20 LU under the loudness of the windows at or above -70 LUFS.",
      ),
    absent: absent.optional(),
  })
  .describe("How far the loudness moves within the sound.")

/** What was measured of one channel. */
export const channel = z.strictObject({
  peak,
  true_peak: truePeak,
  rms,
  dc: z.number().describe("The mean of the channel's samples, where full scale is 1, to six decimals: its DC offset."),
  first: z.number().describe("Its first sample."),
  last: z
    .number()
    .describe("Its last sample. A small step from it to the first does not show that a loop is seamless."),
})

/** A run of samples at full scale in one channel. */
const run = z.strictObject({
  channel: z.int().min(0).describe("The channel, counted from 0."),
  start: z.int().min(0).describe("The run's first sample, counted from the first sample of the sound."),
  length: z.int().min(1).describe("How many samples it holds."),
})

/** The samples at full scale. */
export const fullScale = z
  .strictObject({
    rule: z
      .enum(["whole", "magnitude"])
      .describe(
        "When a sample is at full scale: `whole`, where it is the largest or the smallest value whole numbers of `bits` hold; `magnitude`, where its magnitude is at least 1, for every other stream: one of floating point, and one of which the package knows no depth, as where its coding loses information.",
      ),
    bits: z.int().min(1).max(MAX_WHOLE_BITS).optional().describe("With `whole`: the depth."),
    samples: z.int().min(0).describe("The samples at full scale, over all channels."),
    runs: z.int().min(0).describe("The runs of them: samples at full scale one after another in one channel."),
    list: z.array(run).describe("The runs in the order they start, and by channel where two start together."),
  })
  .describe(
    "The samples at full scale. Clipping is not claimed: one sample at full scale may be a peak that was brought there on purpose.",
  )

/** A length, in samples and in seconds. */
const length = z.strictObject({
  samples: z.int().min(0),
  seconds: z.number().min(0).describe("To the microsecond."),
})

/** A silent stretch inside the sound. */
const stretch = z.strictObject({
  start: z.int().min(0).describe("The stretch's first sample, counted from the first sample of the sound."),
  samples: z.int().min(1),
  seconds: z.number().min(0).describe("To the microsecond."),
})

/** Where the sound is silent. */
export const silence = z
  .strictObject({
    under: z
      .number()
      .optional()
      .describe("The level the call gave, in dBFS: a sample whose magnitude is under it is silent."),
    digital: z
      .literal(true)
      .optional()
      .describe("Present where the call gave no level: only a sample that is exactly 0 is silent."),
    head: length.describe("The silence the measured samples start with."),
    tail: length.describe(
      "The silence they end with. Where every sample is silent, the head and the tail are both all of them.",
    ),
    inside: z
      .strictObject({
        min: length.describe("The least length the call gave, as the samples it comes to."),
        count: z.int().min(0).describe("The silent stretches of at least that length that touch neither end."),
        list: z.array(stretch).describe("Them, in the order they start."),
      })
      .optional()
      .describe("With `min_silence`."),
  })
  .describe("Where every channel is silent at once.")
