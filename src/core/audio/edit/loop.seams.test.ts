import { describe, expect, test } from "bun:test"
import { fadeIn } from "./curves"
import { soundOf } from "./edit.testing"
import { looped, type Seam } from "./loop"

/** The loop of one channel made one frame at a time, with every seam scanned. */
function oneByOne(x: number[], frames: number, crossfade: number) {
  const period = x.length - crossfade
  const made = Array.from({ length: frames }, (_, j) => {
    const k = Math.floor(j / period)
    const i = j - k * period
    if (k < 1 || i >= crossfade) return x[i]!
    return (
      x[period + i]! * fadeIn("quarter_sine", crossfade - 1 - i, crossfade) +
      x[i]! * fadeIn("quarter_sine", i, crossfade)
    )
  })
  const list: Seam[] = []
  for (let start = period; start < frames; start += period) {
    const end = Math.min(frames, start + crossfade)
    let largest_step = 0
    for (let j = start; j <= Math.min(frames - 1, end); j++) {
      largest_step = Math.max(largest_step, Math.abs(made[j]! - made[j - 1]!))
    }
    list.push({ start, end, largest_step })
  }
  return { made, list }
}

describe("the seams of a loop", () => {
  // Sounds whose largest step stands at another place for each crossfade, the whole half of the sound among them.
  const sounds = [
    [0.5, -0.25, 0.125, 0.75, -0.5, 0.0625, 0.25],
    [-0.75, 0.5, 0.25, -0.125, 0.375, 0.875],
    [0.25, -0.5],
  ]

  test.each(sounds.map((x) => [x.length, x] as const))(
    "of a sound of %d frames are those of one made frame by frame",
    (_, x) => {
      for (let crossfade = 0; crossfade <= Math.floor(x.length / 2); crossfade++) {
        for (let frames = 1; frames <= 6 * x.length + 1; frames++) {
          const loop = { frames, crossfade, ...(crossfade > 0 ? { curve: "quarter_sine" as const } : {}) }
          const made = looped(soundOf(1, x), loop, 1000)
          const expected = oneByOne(x, frames, crossfade)
          expect(Array.from(made.sound.samples)).toEqual(expected.made)
          expect(made.list).toEqual(expected.list)
          expect(made.seams).toBe(expected.list.length)
          expect(made.largest_step).toBe(
            expected.list.length === 0 ? undefined : Math.max(...expected.list.map((seam) => seam.largest_step)),
          )
        }
      }
    },
  )

  test("are counted where there are very many, and only those asked for are held", () => {
    const made = looped(soundOf(1, [0.5]), { frames: 1_000_000, crossfade: 0 }, 3)
    expect(made).toMatchObject({ seams: 999_999, largest_step: 0 })
    expect(made.list).toHaveLength(3)
    expect(made.sound.samples).toHaveLength(1_000_000)
  })
})
