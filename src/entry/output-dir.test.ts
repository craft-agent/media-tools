import { describe, expect, test } from "bun:test"
import { userInfo } from "node:os"
import { isAbsolute, join } from "node:path"
import { defaultOutputDir, withOutputDir } from "./output-dir"
import type { EntryProfile } from "./profile"
import {
  parseNamedOptions,
  parseSettings,
  parseTargetSettings,
  parseToolSettings,
  settingsFromOptions,
} from "./settings"
import { failure, profile } from "./settings.testing"

/** A package that has the setting, and a home to resolve it from. */
const saving: EntryProfile = { ...profile, options: { ...profile.options, output_dir: "path" } }
/** The home directory the tests resolve the default from. */
const HOME = "/home/someone"
/** The output directory `saving` gets under `HOME` when no setting names one. */
const DEFAULT = "/home/someone/Downloads/demo-tools"

/** The output directory each way of reading the settings gives a call. */
const read = (argv: string[], env: Record<string, string | undefined>, options?: Record<string, unknown>) => [
  parseSettings(argv, env, saving).options.output_dir,
  parseToolSettings(argv, env, saving).options.output_dir,
  parseTargetSettings(argv, env, saving).options.output_dir,
  settingsFromOptions(options, env, saving).options.output_dir,
]

describe("the output directory when no setting names one", () => {
  test("is the package's folder in the Downloads of the home directory", () => {
    expect(defaultOutputDir(HOME, saving)).toBe(DEFAULT)
    expect(read([], { HOME })).toEqual([DEFAULT, DEFAULT, DEFAULT, DEFAULT])
  })

  test("is taken from the account's home where HOME names no absolute path, whatever the process's own says", () => {
    const own = join(userInfo().homedir, "Downloads", "demo-tools")
    expect(isAbsolute(own)).toBe(true)
    const before = process.env.HOME
    process.env.HOME = "relative/home"
    try {
      for (const env of [{}, { HOME: "relative/home" }, { HOME: "" }])
        expect(read([], env)).toEqual([own, own, own, own])
    } finally {
      process.env.HOME = before
    }
  })

  test("is the package's own folder for the package's own settings", () => {
    const own = { output_dir: "/home/someone/Downloads/media-tools" }
    expect(parseTargetSettings([], { HOME }).options).toEqual(own)
    expect(parseSettings([], { HOME }).options).toEqual(own)
    expect(settingsFromOptions(undefined, { HOME }).options).toEqual(own)
  })

  test("stands where the setting is blank", () => {
    expect(read(["--output-dir= "], { HOME }, { output_dir: " " })).toEqual([DEFAULT, DEFAULT, DEFAULT, DEFAULT])
    expect(read([], { HOME, DEMO_OUTPUT_DIR: " " })).toEqual([DEFAULT, DEFAULT, DEFAULT, DEFAULT])
  })
})

describe("the output directory a setting names", () => {
  test("is the flag's or the option's, then the variable's, with ~ for the home directory", () => {
    const env = { HOME, DEMO_OUTPUT_DIR: "/from/the/variable" }
    expect(read([], env)).toEqual(Array(4).fill("/from/the/variable"))
    expect(read([], env, { output_dir: undefined })).toEqual(Array(4).fill("/from/the/variable"))
    expect(read(["--output-dir", "~/saved/../out"], env, { output_dir: "~/saved/../out" })).toEqual(
      Array(4).fill("/home/someone/out"),
    )
  })

  test("is refused where it is no absolute path", () => {
    expect(failure(() => parseSettings(["--output-dir=out"], { HOME }, saving)).message).toBe(
      "--output-dir must be an absolute path.",
    )
    expect(failure(() => settingsFromOptions({ output_dir: "out" }, { HOME }, saving)).message).toBe(
      'Option "output_dir" must be an absolute path.',
    )
    expect(failure(() => settingsFromOptions({ output_dir: ["/out"] }, { HOME }, saving)).message).toBe(
      'Option "output_dir" must be an absolute path.',
    )
  })
})

describe("options that hold no output directory", () => {
  test("are those of a package without the setting", () => {
    expect(parseSettings([], { HOME }, profile).options).toEqual({})
    expect(settingsFromOptions(undefined, { HOME }, profile).options).toEqual({})
    expect(withOutputDir({ note: "kept" }, () => HOME, profile)).toEqual({ note: "kept" })
  })

  test("are those of a command that reads only the settings it names", () => {
    const named: EntryProfile = { ...saving, options: { ...saving.options, ffmpeg_path: "path" } }
    expect(parseNamedOptions([], { HOME }, ["ffmpeg_path"], named)).toEqual({})
    expect(parseNamedOptions([], { HOME }, ["output_dir"], named)).toEqual({ output_dir: DEFAULT })
  })

  test("the home directory is asked for only where the default is needed", () => {
    const never = () => {
      throw new Error("the home directory was asked for")
    }
    expect(withOutputDir({ output_dir: "/given" }, never, saving)).toEqual({ output_dir: "/given" })
    expect(withOutputDir({}, never, profile)).toEqual({})
  })
})
