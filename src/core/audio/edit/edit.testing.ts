import { MAX_WRITTEN_SAMPLES } from "../../samples/limits"
import type { Sound } from "./sound"

/** A sound at 48,000 samples a second of these samples, the channels of a frame one after another. */
export function soundOf(channels: number, samples: ArrayLike<number>, names?: Sound["names"]): Sound {
  return { rate: 48_000, channels, ...(names && { names }), samples: Float64Array.from(samples) }
}

/** A sound of one channel that claims as many samples as a tool writes, and holds none. */
export function fullSound(): Sound {
  return { rate: 48_000, channels: 1, samples: { length: MAX_WRITTEN_SAMPLES } as unknown as Float64Array }
}

/** What a call throws; undefined where it throws nothing. */
export function thrownBy(call: () => unknown): unknown {
  try {
    call()
  } catch (error) {
    return error
  }
}
