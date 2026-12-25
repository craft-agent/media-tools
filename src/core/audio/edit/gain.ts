import { MAX_SAMPLE_MAGNITUDE } from "../../samples/limits"
import { magnitudeOf } from "../level"
import { refuseLargeMade, type Sound } from "./sound"

/** The farthest from 0 a gain is given, in decibels. */
export const MAX_GAIN = 200

/** The number a gain in decibels multiplies every sample by. */
export function factorOf(decibels: number): number {
  return magnitudeOf(decibels)
}

/**
 * The sound with every sample multiplied by the number a gain in decibels stands for. The samples handed in are
 * changed and given back. A product of a larger magnitude than a sound holds refuses the call.
 */
export function gained(sound: Sound, decibels: number): Sound {
  const factor = factorOf(decibels)
  const { samples, channels } = sound
  for (let index = 0; index < samples.length; index++) {
    const product = samples[index]! * factor
    if (!(Math.abs(product) <= MAX_SAMPLE_MAGNITUDE)) {
      refuseLargeMade(Math.floor(index / channels), index % channels)
    }
    samples[index] = product
  }
  return sound
}
