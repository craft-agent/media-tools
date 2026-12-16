import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { join } from "node:path"
import { createPrograms } from "./call"
import { notRunOf, refusalOf } from "./not-run"
import { contextOf, fakeBuild, makePlace, type Place } from "./programs.testing"

/** A build that lacks an encoder and two filters. */
const LEAN = "ffmpeg-8.1.2"

let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => {
  place.remove()
})

describe("why a program did not run, as a result says it", () => {
  const programs = () => createPrograms(contextOf(place))

  test("a program that is nowhere on PATH", async () => {
    const why = await programs().check({ program: "ffmpeg" })
    if (why.ready) throw new Error("the program should be missing")
    expect(notRunOf(why)).toEqual({
      reason: "program_missing",
      program: "ffmpeg",
      detail:
        "ffmpeg is in no directory of PATH that is searched. A person installs it, or names it with the ffmpeg_path setting.",
    })
    const refusal = refusalOf(why)
    expect(refusal.code).toBe("not_found")
    expect(refusal.details).toEqual({ reason: "program_missing", program: "ffmpeg" })
  })

  test("a setting that names no program, and a program that does not answer", async () => {
    const named = createPrograms(contextOf(place, [], { rsvg_convert_path: join(place.root, "absent") }))
    const unset = await named.check({ program: "rsvg-convert" })
    if (unset.ready) throw new Error("the program should be missing")
    expect(notRunOf(unset).detail).toBe("The rsvg_convert_path setting names no program that can be run.")

    fakeBuild(place.bin, "ffprobe", "rsvg-convert-2.52.5")
    const silent = await programs().check({ program: "ffprobe" })
    if (silent.ready) throw new Error("the program should not answer")
    expect(notRunOf(silent)).toMatchObject({ reason: "program_missing", program: "ffprobe" })
    expect(notRunOf(silent).detail).toStartWith("ffprobe was found and did not answer. ffprobe failed (exit 1)")
  })

  test("a build that lacks what was needed", async () => {
    fakeBuild(place.bin, "ffmpeg", LEAN)
    const why = await programs().check({ program: "ffmpeg", encoders: ["libwebp"], filters: ["subtitles", "scale"] })
    if (why.ready) throw new Error("the build should lack them")
    expect(notRunOf(why)).toEqual({
      reason: "build_lacks",
      program: "ffmpeg",
      lacks: ["encoder libwebp", "filter subtitles"],
      detail: "This build of ffmpeg (8.1.2) lacks encoder libwebp, filter subtitles.",
    })
    expect(refusalOf(why).details).toEqual({
      reason: "build_lacks",
      program: "ffmpeg",
      lacks: ["encoder libwebp", "filter subtitles"],
    })
  })
})
