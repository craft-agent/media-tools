import { ToolError } from "../errors"
import { MAX_SAMPLE_MAGNITUDE } from "../samples/limits"
import { levelOf, rounded } from "./level"
import { LEVEL_DIGITS } from "./schemas"

/**
 * Refuses a sound that whole numbers would cut off: one with a sample whose magnitude is over 1. Such a store has
 * no value past full scale, and a sound that lost its peaks without a word is another sound. The refusal says how
 * many such samples there are and the sample peak, in dBFS and rounded up as the read gives it.
 */
export function refuseCutOff(samples: Float64Array, bits: number): void {
  let count = 0
  let largest = 1
  for (let index = 0; index < samples.length; index++) {
    const magnitude = Math.abs(samples[index]!)
    // A sample past the magnitude a read holds, or no number, is in no sound a tool holds: that limit refuses it.
    if (!(magnitude > 1 && magnitude <= MAX_SAMPLE_MAGNITUDE)) continue
    count++
    if (magnitude > largest) largest = magnitude
  }
  if (count === 0) return
  const peak = rounded(levelOf(largest), LEVEL_DIGITS, "up")
  const past = count === 1 ? "1 sample" : `${count.toLocaleString("en-US")} samples`
  const message = `The sound has ${past} past full scale, with a sample peak of ${peak} dBFS, which whole numbers of ${bits} bits would cut off. A gain brings it under full scale, and floating point holds it as it is.`
  throw new ToolError("invalid_argument", message, {
    details: { samples_past_full_scale: count, sample_peak_dbfs: peak },
  })
}
