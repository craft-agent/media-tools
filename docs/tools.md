# Tools and skills

Every tool the package registers, by toolset. Each media toolset comes with a
skill that tells an agent how to use its tools;
[`settings.md`](settings.md#skills-and-toolsets) says which skills each harness
registers.

## File (`file`)

On by default. Reads what a media file is, which the tools of every medium
lean on, and holds a folder a tool wrote against its record. It saves no
file, so it is registered under `read_only` too.

| Tool                | What it does                                                                                            | Class |
| ------------------- | ------------------------------------------------------------------------------------------------------- | ----- |
| `media_file_read`   | `probe`: what a file's header says it holds, counting nothing; `decode`: what decoding all of it counts | read  |
| `media_record_read` | `verify`: whether the files of a folder a tool wrote are still the bytes its record names               | read  |

Both methods of `media_file_read` tell a file's kind from its bytes, never
from its name, and give its size. For the containers that declare their own
length, `declared_bytes` beside `size_bytes` tells a file that ends early,
with no program.

`probe` reads the header. Of a picture (PNG, JPEG, GIF, WebP, ICO, SVG) the
package reads it itself: the size, the frames, how the picture can hold
transparency, an animation's time, a JPEG's orientation and where a GIF's
first image lies on its screen. Of a video or a
sound (MP4, QuickTime, Matroska, WebM, WAV, FLAC, MP3, AAC in ADTS, Ogg)
`ffprobe` reads it: the container's duration and each stream, a video's with
its size as stored and as shown, its orientation and its two frame rates as
fractions.

- A value the file does not give is left out, with the reason under `absent`.
  Nothing missing reads as 0.
- Every value is the header's claim, as the build of `ffprobe` the result
  names reads it. It is no count of what decodes, and a file that was cut
  short keeps its header.

`decode` reads every frame, so it takes as long as the file is long and is
asked for by name. `ffprobe` says which streams the file holds, and `ffmpeg`
decodes each video and each sound stream once, as stored and with its frame
sync off, writing a line for each frame, which the package counts.

- A video gives the `frames` that decoded beside the `header_frames` its
  header counts, when its first and its last frame come, by the times the
  file gives them, and its `spacing`:
  whether the frames are evenly spaced, with the shortest and the longest
  step, told by their timestamps and never by a frame rate.
- A sound gives its `samples` for one channel, and when its first and its
  last sample come. A last sample further from the first than the samples
  reach tells a gap in the sound's times.
- `ended` says how the decoding ended: `end_of_file`, `time_limit` or
  `failed`. What was counted is given however it ended. `ffmpeg` ends well
  for a file that is cut short, so a decode that reports nothing shows that
  what was counted decoded, never that the file is whole.
- A picture is decoded the same way, a PNG that holds an animation through
  the demuxer that reads its frames, and the frames the package counted in
  the file's structure stand beside those that decoded. An SVG is drawn, not
  decoded.
- A stream whose codec the build does not decode is listed under `not_run`
  with the codec, and the others are decoded.

For both:

- Without a program the read still gives the kind, the size and a picture's
  facts, and lists the rest under `not_run`. `probe` needs `ffprobe` for a
  video or a sound, and `decode` needs `ffprobe` and `ffmpeg`.
  [Programs](programs.md) says how the package finds them.
- No title, language or other text is taken out of a header. What a program
  itself says of the file on its error output comes under `reported`, in
  excerpts, and is data like the file.

### A folder and its record

A tool that writes puts the files of a call into a new folder of their own,
`<output_dir>/<domain>/<time>/`, and writes `record.json` there last. The
record says which bytes were made from which: the tool and its arguments as
they were executed, each source and each file written by its name, its size
and its SHA-256, and the programs that ran. It names its files by their names
alone and has no place for a path or a time of its own, so a folder can be
moved or copied and still be checked. A call that made its folder and did not
finish leaves it without a record. No tool that writes is released yet.

`media_record_read` has one method, `verify`. It takes a folder a call may
read, whoever wrote it, reads the record in it and compares each file the
record names: a size first, and the SHA-256 where the file is as long as the
record says. `limit` and the size of a result cap its lists, never the counts
beside them, and `cut` says how many entries a list left out.

- `files` says of each file whether it is still the bytes the record names
  (`match`), something else (`differ`, in its `size`, its `bytes` or its
  `kind`) or gone (`missing`), those that do not match first. `match_count`
  beside `file_count` says whether every file matches.
- `unnamed` lists what the folder holds beside the record and its files,
  each with what it is.
- `record` says what the folder holds under the record's name: a record that
  is `well_formed`, a file that is `malformed` (with what is wrong, and then
  no file is compared), what is no plain file (`not_a_file`), or nothing
  (`absent`). None of these is an error.
- A record cannot vouch for itself: one replaced together with its folder
  still verifies. A writer's result gives the record's own hash, and so does
  a verification; given back as `record_sha256`, `record.pinned` says whether
  the folder's record is that one or another, where the record was read to
  its end.
- A record names a source by its file's own name and its hash, never by
  where it lay. Given files as `sources`, `given` says of each which of the
  record's sources it is, by its bytes, or that it is none. A file that may
  not be read fails the call, as it fails any read.
- A file that could not be read is `unread` and one the call's time did not
  reach is `not_reached`, and so is the record; a folder that could not be
  listed to its end has no `unnamed`. `failed` and `not_run` list each. What
  was not compared is not clean.
- A file is compared as it is read: one that is written to meanwhile is told
  as the read found it, and a folder that is found to be another one while a
  call reads it fails the call as `stale`.

The read hashes and compares, and nothing more: it measures nothing again and
runs no program, and a file that matches is not thereby good, or agreed to by
anyone. The folder and the files are read inside the working directory, the
output directory or a directory of `input_dirs`, never through a link.

The skill is [`media-file`](../skills/media-file/SKILL.md), shown as
`media-tools:media-file` in Claude Code and `media-tools:file` in Hermes. It
says which number answers which question, what a header can and cannot say,
why two frame rates or two sizes can both be right, and what a record shows.

## Grants (`grants`)

Off by default. Delegates bounded writes for jobs where no person can answer;
see [Writes no one is there to approve](permissions.md#writes-no-one-is-there-to-approve).

| Tool                 | What it does                                             | Class          |
| -------------------- | -------------------------------------------------------- | -------------- |
| `media_grant_create` | ask a person to delegate one tool's writes within limits | administrative |
| `media_grant_read`   | list grants and their use, or read the usage log         | read           |
| `media_grant_revoke` | remove a grant so no more calls run under it             | overwrite      |
