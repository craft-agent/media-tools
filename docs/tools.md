# Tools and skills

Every tool the package registers, by toolset. Each media toolset comes with a
skill that tells an agent how to use its tools;
[`settings.md`](settings.md#skills-and-toolsets) says which skills each harness
registers.

## File (`file`)

On by default. Reads what a media file is, which the tools of every medium
lean on. It saves no file, so it is registered under `read_only` too.

| Tool              | What it does                                                                                            | Class |
| ----------------- | ------------------------------------------------------------------------------------------------------- | ----- |
| `media_file_read` | `probe`: what a file's header says it holds, counting nothing; `decode`: what decoding all of it counts | read  |

Both methods tell a file's kind from its bytes, never from its name, and give
its size. For the containers that declare their own length, `declared_bytes`
beside `size_bytes` tells a file that ends early, with no program.

`probe` reads the header. Of a picture (PNG, JPEG, GIF, WebP, ICO, SVG) the
package reads it itself: the size, the frames, how the picture can hold
transparency, an animation's time and a JPEG's orientation. Of a video or a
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

The skill is [`media-file`](../skills/media-file/SKILL.md), shown as
`media-tools:media-file` in Claude Code and `media-tools:file` in Hermes. It
says which number answers which question, what a header can and cannot say,
and why two frame rates or two sizes can both be right.

## Grants (`grants`)

Off by default. Delegates bounded writes for jobs where no person can answer;
see [Writes no one is there to approve](permissions.md#writes-no-one-is-there-to-approve).

| Tool                 | What it does                                             | Class          |
| -------------------- | -------------------------------------------------------- | -------------- |
| `media_grant_create` | ask a person to delegate one tool's writes within limits | administrative |
| `media_grant_read`   | list grants and their use, or read the usage log         | read           |
| `media_grant_revoke` | remove a grant so no more calls run under it             | overwrite      |
