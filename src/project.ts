import type { OptionSpec } from "./core"

/** What makes this package itself; a project made from the starter sets these once (the setup script does). */
export const PROJECT = {
  /** The plugin, MCP server and program name. */
  name: "media-tools",
  /** The command line the Hermes plugin calls. */
  cli: "media-tools-cli",
  /** Every tool ID starts with `<toolPrefix>_`. */
  toolPrefix: "media",
  /** Every setting's environment variable is `<envPrefix>_<SETTING>`. */
  envPrefix: "MEDIA_TOOLS",
  /** The toolsets, in the order `all` lists them. */
  toolsets: ["file", "image", "audio"] as readonly string[],
  /** The toolsets on when a setting names none. */
  defaultToolsets: ["file", "image", "audio"] as readonly string[],
  /** The package's own settings, which the tools themselves read: each snake_case name and its type, with bounds when it needs them. */
  options: {
    input_dirs: { type: "paths", max: 20 },
    output_dir: "path",
    ffmpeg_path: "path",
    ffprobe_path: "path",
    rsvg_convert_path: "path",
  } as Readonly<Record<string, OptionSpec>>,
  /** The environment variables the tools read besides the settings, which Codex forwards to the server after them. One that holds a credential is also in the Hermes plugin's `SECRET_VARIABLES`. */
  toolVariables: ["PATH", "HOME", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE"] as readonly string[],
} as const
