import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { putBytes } from "../file/file.testing"
import { sourceOf } from "../file/source"
import { readHead } from "../file/tell"
import { openJudged } from "../judged"
import { fakeFrame, fixture, framePicture } from "../pixels/pixels.testing"
import { createPrograms } from "../programs/call"
import { contextOf, makePlace, type Place } from "../programs/programs.testing"
import { CALL_TIMEOUT_MS, startTimeLimit } from "../result"
import { readImagePixels } from "./pixels"
import type { ImageKind } from "./schemas"

/** The place a test runs in. */
let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => place.remove())

/** The read of a picture of these bytes, as a tool makes it. */
async function readOf(name: string, kind: ImageKind, bytes: Uint8Array) {
  const ctx = contextOf(place)
  const file = await openJudged(putBytes(place, name, bytes), ctx)
  const time = startTimeLimit(CALL_TIMEOUT_MS)
  try {
    const source = sourceOf(file)
    const programs = createPrograms({ ...ctx, signal: time.signal })
    return await readImagePixels(file, kind, await readHead(source), source, { programs, time })
  } finally {
    time.end()
    await file.close()
  }
}

describe("the orientation a read of pixels gives", () => {
  test("is the one a JPEG's header gives", async () => {
    fakeFrame(place.bin, "jpeg-turned.jpg")
    const read = await readOf("turned.jpg", "jpeg", framePicture("jpeg-turned.jpg"))
    expect(read.orientation).toEqual({ mirror: false, turn: 90 })
    expect(read.pixels).toMatchObject({ width: 21, height: 13 })
  })

  test("is given where the frame was not read, since the header was", async () => {
    const read = await readOf("turned.jpg", "jpeg", framePicture("jpeg-turned.jpg"))
    expect(read.notRun?.reason).toBe("program_missing")
    expect(read.orientation).toEqual({ mirror: false, turn: 90 })
  })

  test("is none of a PNG", async () => {
    const read = await readOf("still.png", "png", fixture("rgba8.png"))
    expect(read.pixels).toBeDefined()
    expect(read).not.toHaveProperty("orientation")
  })
})
