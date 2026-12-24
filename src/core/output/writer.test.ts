import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { z } from "zod"
import { ANY_TARGET, writeTargets } from "../targets"
import type { ToolSpec } from "../tool"
import { makeWritingPlace, type WritingPlace } from "./output.testing"
import { domainOf, gateOutput, outputTargets, writerResult, writtenFile } from "./writer"

let place: WritingPlace

beforeEach(() => {
  place = makeWritingPlace()
})

afterEach(() => place.remove())

describe("the domain a tool's ID names", () => {
  test("stands between its prefix and its verb, in one part or several", () => {
    expect(domainOf("media_still_create")).toBe("still")
    expect(domainOf("media_audio_mix_create")).toBe("audio_mix")
    expect(domainOf("x1_y2_z3")).toBe("y2")
  })

  test("is none where the ID is no tool's", () => {
    for (const id of [
      "",
      "still",
      "media_still",
      "media__create",
      "Media_still_create",
      "media_still_",
      "_still_create",
    ]) {
      expect(() => domainOf(id)).toThrow("A tool that writes has an ID of a prefix, a domain and a verb.")
    }
  })
})

describe("what a call of a writing tool writes to", () => {
  test("is the folder of the tool's domain, as the setting spells the output directory", () => {
    expect(outputTargets("media_still_create", place.ctx())).toEqual([join(place.out, "still")])
    const spelled = { options: { output_dir: `${place.home}/saved/../Downloads/` } }
    expect(outputTargets("media_audio_mix_create", spelled)).toEqual([join(place.home, "Downloads", "audio_mix")])
    expect(existsSync(place.out)).toBe(false)
  })

  test("is any target for a permission rule where the options name no output directory", async () => {
    const spec: Pick<ToolSpec, "input" | "targets"> = {
      input: z.object({}),
      targets: (_args, ctx) => outputTargets("media_still_create", ctx),
    }
    expect(await writeTargets(spec, {}, { cwd: place.work })).toEqual([ANY_TARGET])
    expect(() => outputTargets("media_still_create", {})).toThrow("Writing a file requires the output directory")
  })
})

describe("the gate of a writing tool", () => {
  test("lets a call through whose output directory qualifies, and makes nothing", async () => {
    await gateOutput(place.ctx())
    expect(existsSync(place.out)).toBe(false)
  })

  test("refuses a call whose output directory does not, before anyone is asked", async () => {
    const refusal = (reason: string) => ({ code: "forbidden", details: { setting: "output_dir", reason } })
    await expect(gateOutput(place.ctx({ options: { output_dir: place.home } }))).rejects.toMatchObject(refusal("home"))
    await expect(gateOutput(place.ctx({ ownDir: place.home }))).rejects.toMatchObject(refusal("kept"))
    await expect(gateOutput({ options: {} })).rejects.toMatchObject({ code: "internal_error" })
  })
})

describe("the form of a writer's result", () => {
  const HASH = "a".repeat(64)
  const file = { name: "a.png", path: "/out/still/20261216-101500/a.png", size_bytes: 3, sha256: HASH }

  test("takes a file with what a tool measured of it added, and nothing a tool did not declare", () => {
    const measured = writtenFile.extend({ width: z.int().min(1) })
    expect(measured.parse({ ...file, width: 64 })).toEqual({ ...file, width: 64 })
    expect(writtenFile.safeParse({ ...file, width: 64 }).success).toBe(false)
    const wrong = [
      { sha256: HASH.toUpperCase() },
      { sha256: HASH.slice(1) },
      { size_bytes: -1 },
      { name: "../a.png" },
      { name: "record.JSON" },
      { path: "" },
    ]
    for (const part of wrong) expect([part, writtenFile.safeParse({ ...file, ...part }).success]).toEqual([part, false])
  })

  test("gives the folder, the record and its hash before the files", () => {
    const result = z.strictObject({ ...writerResult, files: z.array(writtenFile) })
    const made = {
      folder: "/out/still/20261216-101500",
      record: "/out/still/20261216-101500/record.json",
      record_sha256: HASH,
      files: [file],
    }
    expect(Object.keys(result.parse(made))).toEqual(["folder", "record", "record_sha256", "files"])
    expect(result.safeParse({ ...made, record_sha256: "none" }).success).toBe(false)
    expect(result.safeParse({ ...made, folder: "" }).success).toBe(false)
    const { record: _record, ...without } = made
    expect(result.safeParse(without).success).toBe(false)
  })

  test("names no tool, and nothing else of a project", () => {
    const told = Object.values({ ...writerResult, ...writtenFile.shape }).map((part) => part.description)
    for (const description of told) expect(description).not.toMatch(/media|_read\b/)
  })
})
