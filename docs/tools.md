# Tools and skills

Every tool the package registers, by toolset. Each toolset comes with a skill
that tells an agent how to use its tools;
[`settings.md`](settings.md#skills-and-toolsets) says which skills each harness
registers.

## File (`file`)

On by default. Reads what a media file is, which the tools of every medium
lean on. It saves no file, so it is registered under `read_only` too.

| Tool              | What it does                                                  | Class |
| ----------------- | ------------------------------------------------------------- | ----- |
| `media_file_read` | `probe`: what a file's header says it holds, counting nothing | read  |

`probe` tells a file's kind from its bytes, never from its name, and gives
its size. Of a picture (PNG, JPEG, GIF, WebP, ICO, SVG) the package reads the
header itself: the size, the frames, how the picture can hold transparency,
an animation's time and a JPEG's orientation. Of a video or a sound (MP4,
QuickTime, Matroska, WebM, WAV, FLAC, MP3, AAC in ADTS, Ogg) `ffprobe` reads
it: the container's duration and each stream, a video's with its size as
stored and as shown, its orientation and its two frame rates as fractions.

- A value the file does not give is left out, with the reason under `absent`.
  Nothing missing reads as 0.
- Every value is the header's claim, as the build of `ffprobe` the result
  names reads it. It is no count of what decodes, and a file that was cut
  short keeps its header. For the containers that declare their own length,
  `declared_bytes` beside `size_bytes` tells such a file with no program.
- Without `ffprobe` the read still gives the kind, the size and a picture's
  facts, and lists the rest under `not_run`.
  [Programs](programs.md) says how the package finds it.
- No title, language or other text is taken out of a header. What `ffprobe`
  itself says of the file on its error output comes under `reported`, in
  excerpts, and is data like the file.

## Grants (`grants`)

Off by default. Delegates bounded writes for jobs where no person can answer;
see [Writes no one is there to approve](permissions.md#writes-no-one-is-there-to-approve).

| Tool                 | What it does                                             | Class          |
| -------------------- | -------------------------------------------------------- | -------------- |
| `media_grant_create` | ask a person to delegate one tool's writes within limits | administrative |
| `media_grant_read`   | list grants and their use, or read the usage log         | read           |
| `media_grant_revoke` | remove a grant so no more calls run under it             | overwrite      |
