/**
 * How a picture's format lets it hold transparency, as its header says: by a channel of its own, by a palette whose
 * colors carry it, by one color that stands for none, or by a mask beside the picture. A header says what a file
 * can hold, never whether a pixel of it is transparent.
 */
export const TRANSPARENCIES = ["none", "alpha_channel", "palette", "color", "mask"] as const

export type Transparency = (typeof TRANSPARENCIES)[number]

/** The times of an animation that its frames' delays give. */
type AnimationTime = "seconds" | "shortest_frame_seconds" | "longest_frame_seconds"

/** What the headers of an animation's frames say of its time. */
export type Animation = {
  /**
   * How often the file says the animation is played, as its format counts it; 0 stands for without end. Absent
   * where the file gives no count.
   */
  loop_count?: number
  /** The sum of the frames' delays, in seconds to the microsecond. */
  seconds?: number
  /** The shortest and the longest delay of a frame, in seconds to the microsecond. */
  shortest_frame_seconds?: number
  longest_frame_seconds?: number
  /** Why a time is not given, by its name: a frame of the animation gives no delay. */
  absent?: Partial<Record<AnimationTime, string>>
}

/**
 * How a stored picture is brought to the way it is shown: mirrored left to right where `mirror` is set, then
 * turned clockwise by `turn` degrees. The eight pairs are the turns and flips that keep a picture on its grid.
 */
export type Orientation = { mirror: boolean; turn: 0 | 90 | 180 | 270 }

/** A width and a height in pixels. */
export type Size = { width: number; height: number }

/** The size a picture of the stored size has once it is brought to its orientation: a quarter turn swaps the sides. */
export function turned(stored: Size, orientation: Orientation): Size {
  const quarter = orientation.turn === 90 || orientation.turn === 270
  return quarter ? { width: stored.height, height: stored.width } : { width: stored.width, height: stored.height }
}
