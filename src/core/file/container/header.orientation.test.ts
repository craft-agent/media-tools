import { describe, expect, test } from "bun:test"
import { NEWEST, OLDEST, recorded } from "../file.testing"
import type { Orientation } from "../picture/types"
import { streamOfSection, streamRead } from "./container.testing"
import { NO_SUCH_VALUE } from "./header"
import { parseSaid, sectionsOf } from "./said"

/** Each fixture whose container gives a display matrix, with the orientation the matrix is. */
const TURNED: Readonly<Record<string, Orientation>> = {
  "turned-90.mp4": { mirror: false, turn: 90 },
  "turned-180.mp4": { mirror: false, turn: 180 },
  "turned-270.mp4": { mirror: false, turn: 270 },
  "mirrored.mp4": { mirror: true, turn: 0 },
  "mirrored-turned-90.mp4": { mirror: true, turn: 90 },
  "mirrored-turned-180.mp4": { mirror: true, turn: 180 },
  "mirrored-turned-270.mp4": { mirror: true, turn: 270 },
}

/** The rotation in degrees that ffprobe prints beside a fixture's display matrix. */
function printedRotation(name: string): unknown {
  const [stream] = parseSaid(recorded(NEWEST, name))!.streams
  return sectionsOf(stream?.side_data_list)[0]?.rotation
}

describe("the orientation of a video stream", () => {
  test("is the mirror and the turn its display matrix gives, as either build prints the matrix", () => {
    for (const build of [OLDEST, NEWEST] as const) {
      for (const [name, orientation] of Object.entries(TURNED)) {
        const stream = streamRead(name, 0, build)
        expect([build, name, stream.orientation]).toEqual([build, name, orientation])
        expect(stream.display_matrix).toBeUndefined()
      }
    }
  })

  test("is no turn and no mirror where the container gives no matrix", () => {
    for (const name of ["silent.mp4", "clip.mp4", "clip.mkv"]) {
      expect(streamRead(name).orientation).toEqual({ mirror: false, turn: 0 })
    }
  })

  test("tells a mirrored picture from a turned one where ffprobe prints one rotation for both", () => {
    const pairs = [
      ["mirrored.mp4", "turned-180.mp4"],
      ["mirrored-turned-90.mp4", "turned-270.mp4"],
      ["mirrored-turned-270.mp4", "turned-90.mp4"],
    ] as const
    for (const [mirrored, turned] of pairs) {
      expect([mirrored, printedRotation(mirrored)]).toEqual([mirrored, printedRotation(turned)])
      expect(streamRead(mirrored).orientation).not.toEqual(streamRead(turned).orientation)
    }
    // A picture mirrored and turned by 180 degrees is printed with a rotation of none.
    expect(printedRotation("mirrored-turned-180.mp4")).toBe(0)
  })

  test("is none for a matrix that is none of the eight, which is given as it is", () => {
    const none = "The display matrix is no turn or flip that keeps a picture on its grid."
    for (const build of [OLDEST, NEWEST] as const) {
      const stream = streamRead("tilted.mp4", 0, build)
      expect(stream.display_matrix).toEqual([56_755, -32_767, 0, 32_767, 56_755, 0, 0, 0, 1_073_741_824])
      expect([stream.orientation, stream.shown]).toEqual([undefined, undefined])
      expect(stream.absent).toMatchObject({ orientation: none, shown: none })
      expect(stream).toMatchObject({ width: 64, height: 48 })
    }
  })

  test("is none where what stands for the matrix is no matrix", () => {
    const data = [{ side_data_type: "Display Matrix", displaymatrix: "a title a person wrote" }]
    const stream = streamOfSection({ codec_type: "video", width: 64, height: 48, side_data_list: data })
    expect(stream.absent).toMatchObject({
      orientation: NO_SUCH_VALUE,
      shown: "The orientation was not read, so no size as shown follows.",
    })
    expect([stream.orientation, stream.shown, stream.display_matrix]).toEqual([undefined, undefined, undefined])
  })

  test("reads no other side data as a matrix", () => {
    const quarter = "\n0: 0 65536 0\n1: -65536 0 0\n2: 0 0 1073741824\n"
    const turned = [{ side_data_type: "Display Matrix", displaymatrix: quarter }]
    const read = streamOfSection({ codec_type: "video", width: 64, height: 48, side_data_list: turned })
    expect(read.orientation).toEqual({ mirror: false, turn: 90 })
    const data = [{ side_data_type: "Content light level metadata", displaymatrix: quarter }]
    const stream = streamOfSection({ codec_type: "video", width: 64, height: 48, side_data_list: data })
    expect(stream.orientation).toEqual({ mirror: false, turn: 0 })
  })
})

describe("the size a video stream is shown at", () => {
  test("is the stored size with its sides swapped for a quarter turn", () => {
    for (const [name, { turn }] of Object.entries(TURNED)) {
      const quarter = turn === 90 || turn === 270
      expect([name, streamRead(name)]).toEqual([
        name,
        expect.objectContaining({
          width: 64,
          height: 48,
          shown: quarter ? { width: 48, height: 64 } : { width: 64, height: 48 },
        }),
      ])
    }
  })

  test("takes the sample aspect ratio into the width", () => {
    for (const build of [OLDEST, NEWEST] as const) {
      expect(streamRead("wide-samples.mp4", 0, build)).toMatchObject({
        width: 64,
        height: 48,
        sample_aspect_ratio: { num: 4, den: 3 },
        shown: { width: 85, height: 48 },
      })
    }
  })

  test("takes the samples as square where ffprobe gives no ratio, and says so", () => {
    const stream = streamOfSection({ codec_type: "video", width: 64, height: 48 })
    expect(stream.shown).toEqual({ width: 64, height: 48 })
    expect(stream.absent?.sample_aspect_ratio).toBe(
      "ffprobe gives none. The size as shown takes the samples as square.",
    )
  })

  test("is none without a stored size, and where the ratio leaves it no width", () => {
    const sizeless = streamOfSection({ codec_type: "video", width: 0, height: 0, sample_aspect_ratio: "1:1" })
    expect(sizeless.absent).toMatchObject({
      width: "ffprobe gives none.",
      height: "ffprobe gives none.",
      shown: "ffprobe gives no size as stored to work it out from.",
    })
    const thin = streamOfSection({ codec_type: "video", width: 1, height: 48, sample_aspect_ratio: "1:1000" })
    expect(thin.absent?.shown).toBe("The sample aspect ratio leaves the picture no width a result can give.")
    expect(thin.shown).toBeUndefined()
  })
})
