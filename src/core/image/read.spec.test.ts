import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { PROJECT } from "../../project"
import { ALL_TOOLS } from "../../tools"
import { MAX_IMAGE_BYTES, MAX_IMAGE_PIXELS, MAX_IMAGE_SIDE } from "../pixels/limits"
import { makePlace, type Place } from "../programs/programs.testing"
import { annotations, inputJsonSchema, selectTools, type ToolSettings } from "../tool"
import { imageRead } from "./read"
import { refusal } from "./read.testing"
import { IMAGE_METHODS } from "./schemas"

/** The most characters a tool's description has: a model reads every description of every tool. */
const MAX_DESCRIPTION = 3_000

describe("the spec of the image read", () => {
  test("is the read tool of the image toolset, listed in the package", () => {
    expect(ALL_TOOLS).toContain(imageRead)
    expect(imageRead).toMatchObject({ id: "media_image_read", toolset: "image", class: "read" })
  })

  test("is published as a tool that only reads", () => {
    expect(annotations(imageRead)).toMatchObject({ readOnlyHint: true, idempotentHint: true })
  })

  test("is on by default, as its toolset is, and under read_only too", () => {
    expect(PROJECT.toolsets).toContain("image")
    expect(PROJECT.defaultToolsets).toContain("image")
    const toolsets = { names: PROJECT.toolsets, defaults: PROJECT.defaultToolsets }
    const ids = (settings: ToolSettings) => selectTools(ALL_TOOLS, settings, toolsets).map(({ id }) => id)
    expect(ids({})).toContain("media_image_read")
    expect(ids({ read_only: true })).toContain("media_image_read")
    expect(ids({ exclude_tools: ["media_image_read"] })).not.toContain("media_image_read")
  })

  test("lists its one method", () => {
    expect(IMAGE_METHODS).toEqual(["measure"])
  })

  test("takes no argument that names a program, an option or where a file goes", () => {
    expect(Object.keys(imageRead.input.shape).sort()).toEqual([
      "alpha_at_least",
      "backdrops",
      "key_colors",
      "limit",
      "max_offset",
      "max_size_bytes",
      "method",
      "min_contrast",
      "min_margin",
      "palette",
      "path",
    ])
    const schema = inputJsonSchema(imageRead) as { required: string[]; additionalProperties: boolean }
    expect(schema.required.sort()).toEqual(["method", "path"])
    expect(schema.additionalProperties).toBe(false)
  })

  test("names in its description the limits an image is held to, as they are", () => {
    expect(imageRead.description).toContain(`${MAX_IMAGE_PIXELS / 1_000_000} megapixels`)
    expect(imageRead.description).toContain(`${MAX_IMAGE_SIDE.toLocaleString("en-US")} pixels on a side`)
    expect(imageRead.description).toContain(`${MAX_IMAGE_BYTES / (1_024 * 1_024)} MiB`)
  })

  test("has a description a model can afford, which names no harness, caller or model", () => {
    expect(imageRead.description.length).toBeLessThan(MAX_DESCRIPTION)
    expect(imageRead.description).not.toMatch(/claude|codex|opencode|hermes|grok|antigravity|agent|model|llm/i)
  })
})

describe("a call the image read refuses for its arguments", () => {
  /** The place a test runs in. */
  let place: Place

  beforeEach(() => {
    place = makePlace()
  })

  afterEach(() => place.remove())

  test("is one with an argument it does not have", async () => {
    for (const more of [{ output: "x" }, { ffmpeg_path: "/bin/sh" }, { demuxer: "concat" }]) {
      const [name] = Object.keys(more)
      expect(await refusal(place, { path: "a.png", ...more })).toMatchObject({
        code: "invalid_argument",
        message: `Invalid arguments for media_image_read: ${name}: unknown argument`,
      })
    }
  })

  test("is one with no path, or an alpha out of its range", async () => {
    expect(await refusal(place, {})).toMatchObject({ code: "invalid_argument" })
    for (const alpha_at_least of [0, 256, 1.5]) {
      expect(await refusal(place, { path: "a.png", alpha_at_least })).toMatchObject({ code: "invalid_argument" })
    }
  })
})
