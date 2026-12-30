# Contributing to media-tools

Thank you for helping. This guide covers how to propose a change, set up the repository, and get a pull request merged. The rules the code itself follows are in [AGENTS.md](AGENTS.md), which AI coding agents read too. Adding a tool is described step by step in [docs/development.md](docs/development.md).

## Before you start

- Search the [issues](https://github.com/craft-agent/media-tools/issues) and [pull requests](https://github.com/craft-agent/media-tools/pulls?q=is%3Apr) first, closed ones included.
- Open an issue before starting a large change or a new feature, so it can be agreed first.
- A fix for a bug or a documentation error can go straight to a pull request.
- Report a vulnerability privately as [SECURITY.md](SECURITY.md) describes, not in an issue or pull request.

## Setup

You need Node.js `>=24`.

```sh
git clone https://github.com/craft-agent/media-tools.git
cd media-tools
corepack enable
pnpm install
```

## Checks

Run these before you push:

```sh
pnpm run format:check
pnpm run typecheck
pnpm test
python -m unittest discover -s src/hermes/tests
pnpm run build
pnpm run manifests:check
pnpm run smoke
```

The Hermes plugin needs Python 3.11 or later and no packages. After a change to a tool's ID, run `pnpm run build && pnpm run manifests` to update `plugin.yaml`.

CI also runs Hermes' install scan on the tree a release carries, as [RELEASING.md](RELEASING.md#hermes-install-scan) describes. To run it yourself, check out [Hermes Agent](https://github.com/NousResearch/hermes-agent) at the commit `HERMES_AGENT_COMMIT` names in `.github/workflows/tests.yml`, then scan the tree after `pnpm run build`:

```sh
tree="$(mktemp -d)"
git archive HEAD | tar -x -C "$tree"
cp -R dist "$tree/dist"
python scripts/hermes_scan.py --scanner <hermes-agent checkout> "$tree"
HERMES_AGENT_DIR=<hermes-agent checkout> python -m unittest discover -s scripts -p 'test_*.py'
```

`pnpm test` runs against fakes of `ffprobe`, `ffmpeg` and `rsvg-convert`, and passes with none installed. After a change to how a program is found, run or handed a file, to what a tool reads of a file, or to how a call writes its folder, its files and its record, also run the check against the real ones, [once they are installed](docs/programs.md#installing-them):

```sh
pnpm run build
pnpm run check:programs         # under Node.js
bun scripts/check-programs.mjs  # under Bun
```

The check has a call write a folder with its record and holds the folder against it through the built command line: what keeps a write to its names is another set of calls on macOS and on Linux, which a test on one system does not run. It then runs each program through the package on files it judged, and holds the pixels the package reads of [each PNG](src/core/pixels/fixtures/README.md) to those the PNG specification gives and to those `ffmpeg` decodes. It runs the file read on [every fixture](src/core/file/fixtures/README.md#what-the-read-gives), which it holds to what every measured build gives of it, and the image read on [its fixtures](src/core/image/fixtures/README.md#what-the-read-gives) and on the first frame of each picture. It runs the audio read too: on [its own fixtures](src/core/audio/fixtures/README.md), which give what is kept for them with no program, and on sounds among the file read's fixtures, where a stream that loses nothing gives the numbers of the WAV it was made from. And it runs the image write through the built command line: on [the kept cases](src/core/image/edit/fixtures/README.md#what-reads-these) a call can say, of a fit, a crop, a trim, a flattening, a removal and a scaling, where each PNG it writes is held, as the package reads it back and as `ffmpeg` decodes it, to the pixels a second reading of the conventions gives; on a picture it stores as RGBA, where the two readers are held to each other; on a JPEG and its turn; to a JPEG at a quantizer and by a range under a cap; to a WebP where the build has libwebp, and to its refusal where it has not; and with no program to be found. The write is checked first and needs no program; the check ends with 2 when no check failed and a program is not found. CI runs it on macOS and on Linux when the sources, the build or the versions of the runtimes change; it is not among the required checks.

## Commits

Commits follow [Conventional Commits](https://www.conventionalcommits.org/): `type(scope): subject`, in the imperative.

| Type       | For                                              |
| ---------- | ------------------------------------------------ |
| `feat`     | A new tool, option, skill or harness integration |
| `fix`      | Something that did not work as documented        |
| `docs`     | Documentation only                               |
| `ci`       | This repository's own CI and release jobs        |
| `refactor` | Restructuring without a change in behavior       |
| `test`     | Tests only                                       |
| `chore`    | Anything else, such as tooling or a version      |

The scope names the area, such as `core`, `opencode`, `mcp`, `hermes`, `skills` or `ci`. Keep each commit to one change that passes the checks on its own; the body says why, when the subject cannot.

## Pull requests

- Branch from the default branch and keep a pull request to one change.
- Describe what it changes and why, how you checked it, and the issue it closes.

A maintainer labels the pull request. The label decides how far the next version moves:

| Label            | Next version                  |
| ---------------- | ----------------------------- |
| `breaking`       | major                         |
| `feature`        | minor                         |
| `fix`            | patch                         |
| `documentation`  | patch                         |
| `dependencies`   | patch                         |
| any other        | patch                         |
| `skip-changelog` | left out of the release notes |

## License

By contributing, you agree that your contributions are licensed under the project's [license](LICENSE).
