# AGENTS

media-tools is a set of tools for coding agents, implemented once and
delivered to several harnesses (OpenCode, Claude Code, Codex, Grok Build,
Antigravity, Hermes Agent) from this repository. Releases are GitHub Releases
tagged `v<version>`; consumers pin a tag or the same npm version.

## Layout

- `src/project.ts` — the package's identity: name, tool ID prefix, setting
  prefix and toolsets. The Hermes plugin's counterpart is `project.py` in its
  package.
- `src/core/` — the tool contract and the tools. Each tool is a spec with a
  Zod v4 argument schema, an output schema, a toolset and a write class;
  `execute` gets a `ToolContext`.
- `src/<entry>/` — one thin entry point per delivery, which turns the specs
  into that harness's tools: `src/opencode/` (native plugin), `src/mcp/` (the
  stdio MCP server the other plugins bundle), and `src/cli/`, the command line
  the Hermes plugin (Python, in `src/hermes/`) calls.
- `docs/conventions.md` — the rules every tool follows.
- `docs/development.md` — how a tool is added, step by step.
- Tests sit beside the code they test (`*.test.ts`, `bun test`).

## Rules

- **Every tool follows [`docs/conventions.md`](docs/conventions.md).** A
  change to a convention changes that file first, with its reason.
- **`src/core/` knows no harness, no caller and no project.** No harness,
  product or machine names, paths or session conventions in code,
  descriptions or messages; the project's names reach it only through the
  entry points. It uses `node:*` modules only, never a runtime's own globals,
  so it runs on Node and Bun.
- **A tool measures and transforms; it never judges**, and holds no rule of a
  destination: a size, a byte cap, a loudness target and a palette reach it as
  arguments, and a threshold is the caller's. See "Neutral by default" in the
  conventions.
- **A number is the package's own computation**, by the operations whose
  results the language fixes and functions built from them, never
  `Math.log10`, `Math.sin` or their like, and it carries its method. A
  program reads a header, decodes, encodes or draws an SVG; it measures
  nothing.
- **A tool that measures saves no file**, and a tool that writes makes only
  new files under `output_dir`, with their record last. A tool reads only
  from the directories a call may read, and no argument widens what a call
  may read, write or run.
- **A check that did not run is `not_run`, never a pass and never a 0.** A
  missing program fails no measure, and no tool installs one.
- **A program is handed only the file a tool judged**, `ffprobe` and `ffmpeg`
  with its demuxer named, and its argument list is the tool's: no argument of
  a call is a command, a filter graph or a program's option.
- **What a file holds is data**: its metadata, its captions and its names. A
  result carries excerpts and paths, never bytes.
- **A skill names no harness, consumer, provider or model, assigns no roles
  and gives no steps or recipe for what the package cannot run**, and credits
  what it takes from elsewhere in the reference that uses it, in the same
  change.

- **Tool IDs are a public interface.** Permission rules and skills key on them
  (`<prefix>_<domain>_<verb>`); renaming one is a breaking change.
- **A tool's write class is its contract with the harness.** The class sets
  the annotations every entry point publishes, so it must be the strictest
  class the tool's arguments can reach. `read_only` registers no write tool;
  annotations are hints, never the boundary.
- **Every program a tool runs goes through one runner**, which fixes a
  non-interactive environment and maps failures to error codes.
- **Every commit stays small.** The pre-commit hook rejects a commit over 500
  reviewable changed lines; split the change instead of raising the limit.

## Commands

- `pnpm test`, `pnpm run typecheck`, `pnpm run format`, `pnpm run format:check`
- Single file: `bun test <path>`
- `pnpm run build && pnpm run smoke`, `pnpm run manifests:check`
- With the media programs installed: `pnpm run build && pnpm run check:programs`
- Hermes plugin (Python): `python -m unittest discover -s src/hermes/tests`
