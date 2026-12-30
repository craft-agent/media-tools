# The media programs

The tools run three programs that a person installs. No tool and no command
of the package installs, downloads or updates one.

| Program        | What the tools use it for                                                                |
| -------------- | ---------------------------------------------------------------------------------------- |
| `ffprobe`      | reads what a container's header says of a file                                           |
| `ffmpeg`       | decodes what the package does not read itself, and encodes what it does not write itself |
| `rsvg-convert` | draws an SVG                                                                             |

The media toolsets are being built
([Tools and skills](../README.md#tools-and-skills)). The read of the `file`
toolset runs `ffprobe` to read a header and `ffmpeg` to count what decodes,
and each tool to come will treat the programs as this page says.

A tool that needs a program that is not there says so, naming it, and still
answers with what it could do without it. A write that can do nothing without
the program is refused before anyone is asked to approve it. A PNG and a PCM
WAV are read and written by the package itself, with no program.

## Installing them

On macOS, with [Homebrew](https://brew.sh/):

```sh
brew install ffmpeg librsvg
```

On Debian and Ubuntu:

```sh
sudo apt-get install ffmpeg librsvg2-bin
```

`ffprobe` comes with `ffmpeg` in both. Elsewhere, install the packages that
provide the three programs.

Two builds of one version differ in the encoders, the decoders and the
filters they hold, since each is chosen when the program is built. Homebrew's
[`ffmpeg`](https://formulae.brew.sh/formula/ffmpeg) has no WebP encoder and
no `subtitles` or `drawtext` filter, for one, and its
[`ffmpeg-full`](https://formulae.brew.sh/formula/ffmpeg-full) has them.
`ffmpeg-full` is not linked into Homebrew's `bin`, so its programs are named
with the settings below. A tool asks a build for what it needs by name, and a
build that lacks it is reported as lacking it, by that name.

## Seeing what the package finds

`programs` is a command a person runs, never a tool:

```sh
media-tools-cli programs
```

`media-tools-cli` is the package's command line
(`npx -y -p @craftsamo/media-tools@<version> media-tools-cli …`, or
`node <plugin root>/dist/cli.js …` from an installed plugin).

It looks each program up as a call would and asks its build for what the
tools need of it, running nothing but the program's own version, listing and
help commands. It prints a line for each program: its version and where it
is and, for a program found on `PATH` by a link, the file that is started.

What the tools need is, of `ffprobe` and of `ffmpeg`, the protocol of a local
file and the demuxer of each kind of file they read. Of `ffmpeg` it is also
what giving what it decodes and writing a picture take:

- to count a file's frames, the muxer that writes a line for each frame, raw
  video and 16-bit sound to write them from, and the options that keep a
  frame as it is stored;
- to give a sound's samples, the muxer and the encoder that write them as
  64-bit floats, the filter that brings them to that format, and the option
  that keeps the file's names out of what is written;
- to give the first frame of a picture, the muxer that writes it raw, the
  option that keeps `ffmpeg` from converting what its decoder gave, and the
  decoders of a JPEG, a GIF and a WebP;
- to write a JPEG or a WebP from a PNG, the decoder of a PNG, the filter that
  brings a picture to an encoder's layout, FFmpeg's own JPEG encoder, the
  muxer of each format, and the option that keeps the build's name out of a
  file.

libwebp, which writes a WebP, is not in every build, and a call that asks
for a WebP is the only one that needs it. The command says on the line of
`ffmpeg` where its build lacks it, and counts it as no lack, since every
other call runs. A call that asks for a WebP is refused there, before
anything is written, and the refusal names it.

Which other codecs a build decodes is asked when a file is read, for the
streams that file holds.

```text
ffprobe: 8.1.2, at /opt/homebrew/bin/ffprobe -> /opt/homebrew/Cellar/ffmpeg/8.1.2/bin/ffprobe
ffmpeg: 8.1.2, at /opt/homebrew/bin/ffmpeg -> /opt/homebrew/Cellar/ffmpeg/8.1.2/bin/ffmpeg. It writes no WebP: its build lacks encoder libwebp.
rsvg-convert: 2.62.3, at /opt/homebrew/bin/rsvg-convert -> /opt/homebrew/Cellar/librsvg/2.62.3/bin/rsvg-convert
```

It ends with 0 when every program is found, answers and has a build that
lacks nothing every call needs; with 1 otherwise; and with 2, and one line on
standard error, for a mistake in the command line. A program's line says what
is wrong with it: it was not found, it was found and did not answer, or its
build lacks something. When a program was looked for on `PATH` and not found,
the directories that were searched follow, and the entries of `PATH` that were
passed over are named whenever there are any:

```text
ffprobe: 7.1.6-0+deb13u1, at /usr/bin/ffprobe
ffmpeg: 7.1.6, at /usr/local/bin/ffmpeg. Its build lacks demuxer ico.
rsvg-convert: not found. rsvg-convert is in no directory of PATH that is searched. A person installs it, or names it with the rsvg_convert_path setting.
searched: /usr/local/bin, /usr/bin
not searched, being relative or in the working directory: "node_modules/.bin"
```

## Where a program is looked for

- **At the path its setting names**, when the setting is set: `ffprobe_path`,
  `ffmpeg_path` and `rsvg_convert_path`, each one absolute path
  ([Settings](settings.md)). A setting that names no program that can be run
  is not made up for from `PATH`, so a wrong setting shows.
- **Else in the directories of `PATH`**, in order, as they are set where the
  harness runs.
- **Never in a directory of `PATH` that is relative or lies in the working
  directory.** A program in the tree a call works on belongs to that tree,
  not to the person: a tool that only reads runs without anyone's approval,
  and would run whatever a repository carries under a program's name. A
  person who does want such a program names it with its setting.

The command looks in the `PATH` it is run with, and a tool in the `PATH` its
harness was started with. A harness often starts its tools with one that
lacks the directory a program was installed into: a tool then reports as
missing a program that the command finds from a terminal. The setting is for
that. It takes the path the command printed, and is set where the harness
reads its settings ([Settings](settings.md)), as a variable for one:

```text
MEDIA_TOOLS_FFMPEG_PATH=/opt/homebrew/bin/ffmpeg
```

`programs` looks as a call in the directory it is started in would. It takes
`--cwd <dir>` to look as a call in another directory would, and the three
settings as flags (`--ffmpeg-path <path>`) or as their variables, so a path
can be tried before it is set. It reads no other setting.

## How a program is run

A program is started without a shell and with no standard input, in a
directory the tool chooses: the root unless a tool needs another, and never
the working directory of the call. Its environment is one the package builds:
`HOME`, `TMPDIR` and the locale as they are set where the harness runs, a
plain terminal (`NO_COLOR` and `TERM=dumb`) and, as `PATH`, the directories
that were searched, or `/dev/null` where none was. Nothing else of the
harness's environment reaches it, so a wrapper that a setting names cannot
count on a variable of its own.

A run has a time limit and a bound on what is kept of its output. One that
passes either, or whose call is cancelled, is killed at once together with
what it started in its process group.

`ffprobe` and `ffmpeg` decode an input with at most 4 threads, `ffmpeg` runs
a filter graph with as many, and a tool that encodes gives the encoder the
same bound. Both are told the one protocol an input may be opened by, that of
a local file, and the demuxer of the kind the tool told from the file's
bytes, so neither guesses what a file is. A file a call names reaches a program as an open
file, its descriptor 3 and up under `/dev/fd/`, never as the path or the URL
the call gave.

[The conventions](conventions.md#the-media-programs) give each rule with its
reason.
