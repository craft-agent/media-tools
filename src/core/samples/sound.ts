/** How a stream stores a sample: as a whole number of so many bits, or as floating point. */
export type SampleStore = { numbers: "whole"; bits: number } | { numbers: "floating" }

/**
 * Takes the samples of a sound as they arrive, in pieces. A piece holds whole frames, the channels of a frame one
 * after another, as numbers where full scale is 1. It is the reader's own and is written again for the next
 * piece, so a taker keeps nothing of it.
 */
export type TakeSamples = (piece: Float64Array) => void

/** The bytes a sample takes as a 64-bit float. */
export const FLOAT_BYTES = 8

/**
 * The samples a second and the channels of the samples a reader hands on: what a decoder says of what it writes, in
 * the header before its samples, and never what a header of the file claimed.
 */
export type Geometry = { rate: number; channels: number }

/** Called once, when a decoder has said what it writes: gives the taker of the samples, or refuses the sound. */
export type StartSamples = (geometry: Geometry) => TakeSamples
