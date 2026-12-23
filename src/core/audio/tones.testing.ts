/**
 * The signals the tests of the measures of a sound are given: tones written out as samples of 24 bits, and the ways
 * a sound is cut into pieces.
 */

/** One stretch of a sound: how long it lasts, and for each channel a tone as its frequency in Hz, its peak in dBFS (undefined for silence) and its phase in degrees at the start of the whole sound (0 where none is given). */
export type Part = {
  seconds: number
  tones: readonly (readonly [hz: number, peak: number | undefined, phase?: number])[]
}

/** The number a sample of 24 bits is a whole number over. */
const FULL_SCALE_24_BITS = 8388608

/** The frames of a piece where none are asked for. */
const PIECE_FRAMES = 4096

/** The frames a part holds. */
function framesOfPart(rate: number, part: Part): number {
  return Math.floor(part.seconds * rate + 0.5)
}

/** The frames a sound of these parts holds. */
function framesOfSound(rate: number, parts: readonly Part[]): number {
  return parts.reduce((frames, part) => frames + framesOfPart(rate, part), 0)
}

/** What a sample at a frame of a sound of so many frames is multiplied by: a fade of so many frames in and out. */
function fadeAt(frame: number, frames: number, fadeFrames: number): number {
  if (frame < fadeFrames) return frame / fadeFrames
  if (frames - 1 - frame < fadeFrames) return (frames - 1 - frame) / fadeFrames
  return 1
}

/** Hands the samples of the parts one after another to `take`, in pieces of `pieceFrames` frames. */
export function feedTones(
  rate: number,
  parts: readonly Part[],
  take: (piece: Float64Array) => void,
  options: { fadeFrames?: number; pieceFrames?: number } = {},
): void {
  const { fadeFrames = 0, pieceFrames = PIECE_FRAMES } = options
  const channels = parts[0]!.tones.length
  const frames = framesOfSound(rate, parts)
  let part = 0
  let partEnd = framesOfPart(rate, parts[0]!)
  for (let start = 0; start < frames; start += pieceFrames) {
    const piece = new Float64Array(Math.min(pieceFrames, frames - start) * channels)
    for (let at = 0; at < piece.length; at += channels) {
      // The frames are counted on through the parts, so the phase of a tone carries on.
      const frame = start + at / channels
      while (frame >= partEnd) partEnd += framesOfPart(rate, parts[++part]!)
      const fade = fadeFrames > 0 ? fadeAt(frame, frames, fadeFrames) : 1
      for (let channel = 0; channel < channels; channel++) {
        const [hz, peak, phase = 0] = parts[part]!.tones[channel]!
        if (peak === undefined) continue
        const angle = (phase * Math.PI) / 180 + (2 * Math.PI * hz * frame) / rate
        const value = Math.pow(10, peak / 20) * Math.sin(angle) * fade
        piece[at + channel] = Math.floor(value * FULL_SCALE_24_BITS + 0.5) / FULL_SCALE_24_BITS
      }
    }
    take(piece)
  }
}

/** The same samples as one array. */
export function soundOf(rate: number, parts: readonly Part[], fadeFrames?: number): Float64Array {
  const sound = new Float64Array(framesOfSound(rate, parts) * parts[0]!.tones.length)
  let at = 0
  const keep = (piece: Float64Array): void => {
    sound.set(piece, at)
    at += piece.length
  }
  feedTones(rate, parts, keep, { fadeFrames })
  return sound
}

/** Whole numbers from 0 to under 2,147,483,647 one after another, the same ones for the same seed from 1 on. */
export function integersFrom(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 48271) % 2147483647
    return state
  }
}

/** Hands a sound to `take` in pieces of the frames that `nextFrames` gives one after another; a piece may be empty. */
export function takeCut(
  sound: Float64Array,
  channels: number,
  take: (piece: Float64Array) => void,
  nextFrames: () => number,
): void {
  const frames = sound.length / channels
  let at = 0
  while (at < frames) {
    const count = Math.min(nextFrames(), frames - at)
    take(sound.subarray(at * channels, (at + count) * channels))
    at += count
  }
}
