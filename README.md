# media-tools

Media tools for coding agents: image, video and audio measurements, edits and craft skills.

It runs in OpenCode, Claude Code, Codex, Grok Build, Antigravity, Hermes Agent
and any other MCP host, and needs [Node.js](https://nodejs.org/) 24 or later.

## Install

Install from a release, never from the default branch: only a release tag
carries the built `dist/`. In the commands below, `<version>` is a release's
version (`1.2.3`).

OpenCode takes the package in `opencode.json`:

```json
{
  "plugins": [{ "package": "@craftsamo/media-tools@<version>" }],
  "permissions": [{ "action": "media_*", "resource": "*", "effect": "ask" }]
}
```

The other harnesses install it as a plugin:

```sh
# Claude Code
claude plugin marketplace add craft-agent/media-tools#v<version>
claude plugin install media-tools@media-tools

# Codex
codex plugin marketplace add craft-agent/media-tools --ref v<version>
codex plugin add media-tools@media-tools

# Grok Build
grok plugin install craft-agent/media-tools@v<version> --trust

# Antigravity
agy plugin install https://github.com/craft-agent/media-tools/tree/v<version>

# Hermes Agent installs a commit: <sha> is the one the release tag names
gh api repos/craft-agent/media-tools/commits/v<version> --jq .sha
hermes plugins install craft-agent/media-tools --ref <sha>
hermes plugins enable media-tools
```

[`docs/install.md`](docs/install.md) covers OpenCode V1, any other MCP host,
and what each harness needs to know after installing.

## Tools and skills

Each media toolset comes with a skill that tells an agent how to use its tools.

- **File** (`file`): reads what a media file is, told from its bytes: what
  its header says of it (its container and streams, its size as stored and as
  shown, its frame rates) and what decoding it counts. It also holds a folder
  a tool wrote against the record in it: whether each file is still the bytes
  the record names. Its skill is `media-file`.
- **Image** (`image`): measures the pixels of a picture: how much of it is
  transparent, where its content sits, which colors it holds, what is left
  of a key color and how far it is from a palette. Its skill is
  `media-image`.
- **Audio** (`audio`): measures the samples of a sound: its loudness and its
  range, its peaks and levels, its samples at full scale and its silence. It
  also writes a new sound from one or several: a range of it, with silence,
  fades or gain, brought to a level, reversed, with its channels, its rate,
  its pitch or its speed changed, looped to a length or with another sound
  joined, as a WAV. Its skill is `media-audio`.
- **Grants** (`grants`, off by default): delegates bounded writes for jobs
  where no person can answer.

The other media tools and their skills are being built, and no media tool is
released yet. A tool that measures saves no file, so `read_only` leaves every
measure and takes only the tools that write:

| Toolset | What it will do                                                                                                                                                                                                                         | Writes                                     |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `image` | fit, cut out and encode an image; lay images out as a sheet or an atlas; draw an icon set from one SVG                                                                                                                                  | new images, under one directory            |
| `video` | pull stills and a contact sheet from a video; write a clip from a range of one, with or without its sound, at the size, rate and format asked; join clips under one soundtrack, with captions; check pixel-exact video against its grid | new stills and videos, under one directory |
| `audio` | edit and convert a sound; render a mix from a timeline; synthesize a sound from a description                                                                                                                                           | new sounds, under one directory            |

Skills that need no tool hold craft knowledge for directing and revising an
image, a clip or a sound. They belong to no toolset, so no selection of
toolsets leaves them out:

- **Creative direction** (`media-creative-direction`): finding a direction,
  saying it so that the result can be checked, and testing why a result
  falls short.
- **Visual craft** (`media-visual-craft`): carrying an effect out in a still
  picture: composition, type, text set in Japanese, surface and light,
  symbols and characters, sets of assets, and a brief for a generated image.
- **Motion craft** (`media-motion-craft`): carrying an effect out in time:
  timing and spacing, continuity, an interface in a produced piece,
  explanation and performance, a brief for a generated shot, and the review
  of motion.
- **Sound craft** (`media-sound-craft`): carrying an effect out in sound:
  the design of a sound, composition, arrangement, a spoken performance,
  speech in Japanese, a brief for generated audio, and review by listening.
- **Motion vocabulary** (`media-motion-vocabulary`): naming a motion in a
  film, an animation or a clip: one name for each, with a Japanese alias,
  what a viewer sees or hears, its feel, what it is for and what tells it
  from its neighbors. A dictionary, which gives no rule and no build.

The tools measure and transform, and never judge a look or a sound: a size, a
byte cap and a loudness target reach a tool as arguments. They read local
files only, call no generation model, and run `ffmpeg`, `ffprobe` and
`rsvg-convert` where a person installed them, installing nothing.
[`docs/programs.md`](docs/programs.md) says how to install the three and how
to see what the package finds of them.

[`docs/tools.md`](docs/tools.md) lists every tool with what it does and its
write class, and the craft skills.

## Documentation

| Document                           | What it covers                                                                |
| ---------------------------------- | ----------------------------------------------------------------------------- |
| [Install](docs/install.md)         | every harness's install steps and what to know after installing               |
| [Tools](docs/tools.md)             | every tool with what it does and its write class; the craft skills            |
| [Programs](docs/programs.md)       | the programs the tools run, installing them, and seeing what was found        |
| [Settings](docs/settings.md)       | the settings, their flags and variables, and where each harness reads them    |
| [Permissions](docs/permissions.md) | which calls each harness asks about, and grants for writes no one can approve |
| [Development](docs/development.md) | adding a tool, declaring its options, and the repository's layout             |
| [Conventions](docs/conventions.md) | how the tools are named and how they behave                                   |
| [Releasing](RELEASING.md)          | how a release is made                                                         |
| [Contributing](CONTRIBUTING.md)    | how to propose a change and get it merged                                     |

## License

[AGPL-3.0 with Commons Clause](LICENSE)
