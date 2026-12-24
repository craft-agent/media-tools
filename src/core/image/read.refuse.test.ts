import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { truncateSync } from "node:fs"
import { isAbortError } from "../errors"
import { put, putBytes } from "../file/file.testing"
import { MAX_IMAGE_BYTES } from "../pixels/limits"
import { pngOf } from "../pixels/pixels.testing"
import { RGBA_BYTES } from "../pixels/rgba"
import { contextOf, makePlace, type Place } from "../programs/programs.testing"
import { refusal } from "./read.testing"

/** The place a test runs in. */
let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => place.remove())

/** A picture of one transparent pixel, which the read would measure. */
const DOT = pngOf({ width: 1, height: 1, data: new Uint8Array(RGBA_BYTES) })

describe("a file the image read refuses", () => {
  test.each([
    [
      "icons.ico",
      "ico",
      "The file is ICO, and the read measures PNG, JPEG, GIF or WebP alone. An ICO holds a set of images, and the read measures a file that is one picture.",
    ],
    [
      "mark.svg",
      "svg",
      "The file is SVG, and the read measures PNG, JPEG, GIF or WebP alone. An SVG has no pixels until it is drawn.",
    ],
    ["tone.wav", "wav", "The file is WAV, and the read measures PNG, JPEG, GIF or WebP alone."],
  ])("is %s, a kind whose pixels it does not measure", async (name, kind, message) => {
    expect(await refusal(place, { path: put(place, name) })).toMatchObject({
      code: "invalid_argument",
      message,
      details: { kind },
    })
  })

  test("is one of more bytes than the file of an image may take, before any of it is read", async () => {
    // A file of nothing but zeros is of no kind, which a read of its first bytes would refuse it for.
    const path = putBytes(place, "long.png", new Uint8Array(0))
    truncateSync(path, MAX_IMAGE_BYTES + 1)
    expect(await refusal(place, { path })).toMatchObject({
      code: "invalid_argument",
      message: "The file takes more than the 268,435,456 bytes the file of an image may take.",
      details: { limit_bytes: 268_435_456 },
    })
    // At the limit the file is read, and refused for what it is.
    truncateSync(path, MAX_IMAGE_BYTES)
    expect(await refusal(place, { path })).toMatchObject({
      code: "invalid_argument",
      message: expect.stringContaining("The file is none of the kinds the tools read"),
    })
  })

  test("is one outside the directories a call may read", async () => {
    const outside = putBytes({ ...place, cwd: place.root }, "outside.png", DOT)
    for (const path of [outside, "../outside.png", "/etc/hosts"]) {
      expect([path, await refusal(place, { path })]).toEqual([path, expect.objectContaining({ code: "forbidden" })])
    }
  })

  test("is one that is not there", async () => {
    expect(await refusal(place, { path: "missing.png" })).toMatchObject({
      code: "not_found",
      message: "No file is at the path.",
    })
  })
})

describe("a call that was cancelled before it starts", () => {
  test("throws its cancellation", async () => {
    const call = new AbortController()
    call.abort()
    const path = putBytes(place, "dot.png", DOT)
    expect(isAbortError(await refusal(place, { path }, { ...contextOf(place), signal: call.signal }))).toBe(true)
  })
})
