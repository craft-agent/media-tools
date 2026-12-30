# Tools and skills

Every tool the package registers, by toolset. Each media toolset comes with a
skill that tells an agent how to use its tools;
[`settings.md`](settings.md#skills-and-toolsets) says which skills each harness
registers. The skills that need no tool are [at the end](#craft-skills).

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
finish leaves it without a record. `media_image_create` writes so, into
`<output_dir>/image/`.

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

## Image (`image`)

On by default. Measures the pixels of a picture, and writes a new image from
one. The read saves no file, so it is registered under `read_only` too; the
write is not.

| Tool                 | What it does                                                                                                                                       | Class |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `media_image_read`   | `measure`: what a picture's pixels count: its alpha, where its content sits, its colors, what is left of a key color, how far it is from a palette | read  |
| `media_image_create` | writes a new image from one: turned, cropped, trimmed, fitted onto a canvas, cut out of a flat background or flattened, as a PNG, a WebP or a JPEG | add   |

`measure` reads every pixel of one PNG, JPEG, GIF or WebP as 8-bit RGBA, with
alpha not multiplied in, and counts. An ICO holds a set of images and an SVG
has no pixels until it is drawn, so each is refused.

- `alpha` gives how many pixels are fully transparent (0), partly transparent
  (1 to 254) and opaque (255), and the mean alpha in levels from 0 to 255.
- `box` is the smallest box around every pixel that is not fully transparent,
  with its `margins` to the four edges and the `offset` of its middle from
  the picture's. With `alpha_at_least`, `box_at_least` is the box around the
  pixels of at least that alpha, so that a faint edge does not decide where a
  subject is. A picture with no such pixel has no box, with the reason under
  `absent`.
- `colors` gives the colors of the opaque pixels: how many there are, and the
  most common with the pixels that have exactly each. None is quantized, so
  a color one level off another is another color.
- With `key_colors`, up to 8 colors each with a tolerance of its own,
  `key_colors` counts for each the pixels that show and match it, the opaque
  and the partly transparent apart, with the box around them and where the
  first are. That is what is left of a background that was keyed out, or a
  part of the subject of the same color: which of the two is the reader's to
  tell, and the places are there to tell it by.
- With `palette`, up to 256 colors and a tolerance, `palette` counts the
  pixels whose color matches none of them and, where any pixel shows, gives
  the one furthest from the palette with its distance, which is the largest
  difference of a channel.
- With `backdrops`, up to 16 colors, `contrast` is the WCAG 2 ratio of the
  picture's most common opaque color to each, where any pixel is opaque: the
  exact ratio, cut to three decimals and never rounded up, so that it does
  not read as a ratio it does not reach. It is a ratio of two colors, and
  says nothing of where either is in the picture.
- `pixels` says how the pixels were read: what decoded them, which picture of
  the file they are and, for a frame a decoder gave, its layout and how it
  became red, green and blue.

Two colors match when no channel differs by more than the tolerance, which is
0 unless the call gives one. A fully transparent pixel is counted in no
measure of a color: it shows none, and the color it stores is not the
picture's. `limit` caps the list of colors and the places of each key color,
and `cut` counts what was left out.

A threshold is the caller's, and none is built in. Each one a call gives is
answered under `thresholds`, with the number it was held against, as the
result gives it, and whether that meets it:

| Threshold                   | Held against                                       |
| --------------------------- | -------------------------------------------------- |
| `max_size_bytes`            | the file's size                                    |
| `min_margin`                | the least of the four margins of the content's box |
| `max_offset`                | the larger of the two offsets of that box's middle |
| `max_pixels` of a key color | the pixels that show and match it                  |
| `max_off` of a palette      | the pixels off it                                  |
| `min_contrast`              | the ratio to each backdrop                         |

The box is `box_at_least` where the call gives `alpha_at_least`, and `box`
otherwise. A number that could not be taken, such as the margin of a picture
in which nothing shows, is answered with its reason and with no `met`: what
was not measured is not met. The answers stand in the order of the table, and
those of the key colors and of the backdrops in the call's order.

Where the pixels come from:

- A PNG's are read by the package itself, with no program, as the PNG
  specification gives them: the same file gives the same numbers on every
  machine. A PNG that does not fit itself, by a chunk's checksum or by the
  length of its picture data, is refused, naming what is wrong. Of a PNG that
  holds an animation the still picture is measured.
- Of a JPEG, a GIF and a WebP, `ffmpeg` decodes the first frame, as stored
  and with no turn the file asks for, and the package makes the pixels of the
  planes its decoder gives. Where `lossy` is true they are the reading of the
  build under `programs`: another decoder can give others.
- A GIF's frame is its whole screen. Where its first image is not all of
  it, `pixels.first_image` says where the image lies, and what is around it
  is the decoder's filling, counted with the rest: the screen's background
  color, or full transparency. Decoders do not agree on it.
- Without `ffprobe` or `ffmpeg` the read still gives the kind, the size and
  the picture's size, and lists the pixels under `not_run`. A frame that did
  not decode is under `failed`, and what a program said of the file under
  `reported`. [Programs](programs.md) says how the package finds them.
- A picture is at most 48 megapixels and 32,767 pixels on a side, in a file
  of at most 256 MiB. A larger file is refused before any of it is read, and
  a larger picture on its header.

No number says how a picture looks, and no threshold is built in.

### Writing a new image

`media_image_create` writes one new image from one PNG, JPEG, GIF or WebP, and
never changes its source. Its pixels are read as the read above reads them: a
PNG's by the package itself, the still picture of one that holds an
animation, and of a JPEG, a GIF or a WebP the first frame, for which a call
needs both `ffprobe` and `ffmpeg`. `operations` lists what is done to the
picture, in the order it is done, each on the picture the one before it left:
at most 16, and with none the picture is written as it is stored. No order is
built in: a trim before a fit and a fit before a trim are two pictures.

| Operation | What it does                                                                                                   | Takes                                                                            |
| --------- | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `turn`    | mirrors and turns the picture by the orientation its file gives, which is read of a JPEG alone, once in a call | nothing                                                                          |
| `crop`    | keeps a box, which must lie inside the picture at that step                                                    | `x`, `y`, `width`, `height`                                                      |
| `trim`    | keeps the box around every pixel that is not fully transparent, or of at least an alpha                        | `alpha_at_least`, 1 unless given                                                 |
| `fit`     | gives a canvas of a size, with the picture contained in it, covering it or padded into it                      | `mode`, `width`, `height`, `place`, and `fill` and `rule` where its mode uses it |
| `remove`  | makes a flat background of one color fully transparent, by a flood from the picture's edge or by a key         | `color`, `by`, and `tolerance`, 0 unless given                                   |
| `flatten` | lays every pixel over one opaque color                                                                         | `color`                                                                          |

- A picture is written as stored unless the call lists `turn`. The
  orientation a `turn` applies is read of a JPEG alone, and
  `source.orientation` gives it. `written_as` is `shown` where the call
  turned a JPEG and `stored` otherwise: a picture of another kind is left as
  it is, also with `turn` listed. What is written carries no orientation.
- By `contain` the picture is scaled by one factor to lie inside the canvas,
  and the rest is filled. By `cover` it is scaled to cover the canvas, and
  what lies outside is cut. By `pad` it is not scaled: the rest is filled,
  and a picture wider or higher than the canvas is refused. Each way the
  result is the canvas asked for.
- Nothing in a fit has a default. `place` is where the picture lies:
  `middle`, an edge (`top`, `left`, `right`, `bottom`) or a corner
  (`top_left`, `top_right`, `bottom_left`, `bottom_right`). `fill`, for
  `contain` and `pad`, is `transparent` or a color as `#rrggbb`. `rule`, for
  `contain` and `cover`, is how the picture is scaled: `nearest` copies the
  nearest pixel and makes no new color, `box` takes the mean of what a pixel
  covers, `triangle` goes in a straight line between neighbors, and
  `catmull_rom` and `mitchell` are the two cubics in common use, the first
  the sharper. A field an operation does not use is refused, as is one it
  needs and lacks.
- A `remove` takes the `color` of the background as `#rrggbb`. A pixel
  matches it where it shows and no channel differs from it by more than the
  `tolerance`. By `flood` the pixels that match and are reached from the
  picture's edge are removed: the flood starts at every pixel of the edge and
  goes from a pixel to the four beside it, through pixels that match and
  through fully transparent ones, so a pocket of the color that the subject
  encloses stays, and a second removal reaches what a first one uncovered. By
  `key` every pixel that matches is removed, wherever it lies. A removed
  pixel is fully transparent and holds no color. No edge is eaten into and
  nothing is made partly transparent, so what is left of the color at an edge
  is there to be counted. Neither way is a default, and the color is the
  call's to give: none is taken from a corner of the picture.
- The arithmetic is the package's own, on the stored values: no color
  profile and no gamma is applied, color is weighed by alpha where a picture
  is scaled, and a value is rounded once. From the same pixels the same call
  gives the same pixels on every machine and under every runtime. A PNG's
  pixels are the same everywhere, and those `ffmpeg` decoded are that
  build's, as the read above says of them.
  [The conventions](conventions.md#numbers) give each rule to the pixel.

`format` says which type is written, and none is a default:

- `png` is written by the package itself, with no program: as a palette where
  the picture has at most 256 colors, as RGB where every pixel is opaque and
  as RGBA otherwise. It holds every pixel exactly, no color is dropped to
  make it smaller, and it is read back before it is kept.
- `webp` is written by `ffmpeg` through libwebp: with `lossless`, or at a
  `quality` from 0 to 100 as libwebp counts it. Alpha is kept either way. One
  written without loss is held against the pixels that went in before it is
  kept: the alpha of every pixel, and the color of every pixel that shows.
  The color a fully transparent pixel stores is not kept. A WebP has at most
  16,383 pixels on a side, and a larger picture is refused for it.
- `jpeg` is written by FFmpeg's own encoder at a `quantizer` from 2 to 31,
  where less is finer, with its color at full resolution or at half along
  both axes, as `chroma` says (`full`, `half`), which the written file is
  held to before it is kept. A JPEG holds no alpha, so a picture with a pixel
  that is not opaque is refused until the call lists `flatten`.

Neither scale is turned into the other: a quality of 80 is no quantizer, and
no number stands for both. What an encoder is told beside it is the same in
every call, and a file holds no comment, no time and no name of the build
that wrote it. The same call gives the same bytes under one build, and
another build writes others. Whatever `ffmpeg` wrote is read back before it
is kept: its kind from its bytes, and its pixels as `ffmpeg` decodes them.

With `max_size_bytes`, a quality or a quantizer can be a range: `quality_min`
and `quality_max`, or `quantizer_min` and `quantizer_max`. The file is then
of the finest value found to meet the cap, by halving the range: the finest
is tried first, then the coarsest, then the middle of what is left, at most
nine encodes for the 101 values of a quality. Where neither end meets the
cap, the smaller of their two files is written all the same, the finer where
they are of one size, and the cap is answered as not met. The search takes
the bytes to grow with the quality, which they do not always do, so the
result gives every value it tried with its bytes.

The file goes into a new folder, `<output_dir>/image/<time>/`, as
`<name>.png`, `<name>.webp` or `<name>.jpg`, with `image` for the name where
the call gives none, and with `record.json` beside it. A `name` is of
lowercase letters, digits, `-` and `_`, from a letter or a digit on, and has
at most 40 characters. A second call makes a second folder.

- `operations` gives each operation as it ran, with the size of the picture
  after it. A `trim` gives the `box` it kept. A `fit` gives the size the
  picture was `scaled` to with `scale_x` and `scale_y`, where it lies (`x`,
  `y`), what was `filled` of the canvas on each side, and what of the picture
  lies `outside` it on each side and was cut. A `remove` gives the pixels
  that `matched`, those of them a flood `reached` from the edge and those it
  did not (`unreached`, with `unreached_box` around them), whichever way it
  removed by, and how many it `removed`: a key removes the first count and a
  flood the second, so the third is how the two differ.
- `files` gives of the one file its `kind`, told from its bytes, its size in
  pixels and in bytes, how its `pixels` were read back and its `alpha` as the
  read counts it, all taken from the file as written. A PNG says how it is
  `stored`. A WebP and a JPEG say their `encoding`, which is the value the
  file was written at and, with a range, every value `tried` with its bytes,
  in the order tried; and under `reported` what `ffmpeg` and `ffprobe` said
  as the file was written and read back. Where the call removes a
  background, `key_colors` gives what is left in the file of each color a
  removal named, as the read counts a key color: the pixels that show and
  match it, with the box around them and where the first are. At most 50
  places are given of each, and `cut` counts the rest.
- `max_size_bytes` is a cap the result answers under `thresholds`, with the
  file's size beside it. Nothing is cropped, scaled or dropped to meet it,
  and a file over the cap is written all the same.

A call that cannot run is refused before anyone is asked: operations or an
encoding that cannot be executed, an output directory that does not qualify,
a source that is no image or whose header gives a picture past the limits,
and a program that is missing or whose build lacks what the call needs of it.
For a source that is no PNG that is reading its first frame, the decoder of
its kind among it. For a format that is no PNG it is writing the file and
reading it back. Not every build of `ffmpeg` writes a WebP, and no other
program stands in for one that does not: [Programs](programs.md) says which
do. A PNG is made into a PNG with no program installed. A picture keeps to 48
megapixels and 32,767 pixels on a side at every step, and a call whose 300
seconds pass before its file is written fails and writes nothing. Where a
program fails on the source or on the file it wrote, the call fails with what
the program said under `details.reported`: excerpts, which are data.

The skill is [`media-image`](../skills/media-image/SKILL.md), shown as
`media-tools:media-image` in Claude Code and `media-tools:image` in Hermes. It
says which number answers which question, what the numbers can and cannot
show of a cutout that kept a part of its background or lost a part of its
subject, and what a decoded picture can and cannot promise. Of a new image
it says what each operation changes and what it leaves, how containing,
covering and padding differ and what each rule of scaling does, what a
destination's requirement becomes as arguments and which requirements the
arguments cannot say, how the color of a background is found and what a
wider tolerance takes, and how a cutout is looked at on contrasting grounds.

## Audio (`audio`)

On by default. Measures the samples of a sound. It saves no file, so it is
registered under `read_only` too.

| Tool               | What it does                                                                                                 | Class |
| ------------------ | ------------------------------------------------------------------------------------------------------------ | ----- |
| `media_audio_read` | `measure`: a sound's loudness and its range, its peaks and levels, its samples at full scale and its silence | read  |

`measure` reads every sample of one sound stream, at the stream's own rate
and in its own channels, as numbers where full scale is 1: of a WAV, a FLAC,
an MP3, an AAC in ADTS or an Ogg file, or of an MP4, a QuickTime, a Matroska
or a WebM file. Where a file holds more than one sound stream, `stream` names
the one to measure by its `index`, as `media_file_read` gives it. A file that
holds several and is given none is refused, naming where they are, and so is
a file that holds no sound.

- `peak` is the sample peak: the largest magnitude among the samples, which
  is exact, with its level in dBFS. `true_peak` is an estimate of the peak
  between them, in dBTP: the larger of the sample peak and what four times
  oversampling gives, by the filter of ITU-R BS.1770-5, Annex 2.
- `rms` is the level of the root of the mean square. `channels` gives the
  same peaks and levels of each channel alone, with its DC offset, which is
  the mean of its samples, and its first and last sample.
- `loudness` is the integrated loudness of ITU-R BS.1770-5, in LUFS, with how
  many blocks of 400 milliseconds the sound holds, how many the two gates
  kept, and the weight each channel counted with. `loudness_range` is the
  range of EBU Tech 3342, in LU, between the two levels it gives: the range
  is taken before the two are rounded, so it can be a hundredth off what
  they give as they are printed.
- `full_scale` counts the samples at full scale and the runs of them, each
  with its channel, its first sample and its length. For a stream of whole
  numbers, full scale is the largest and the smallest value its depth holds;
  for any other, a magnitude of at least 1. Clipping is not claimed: one
  sample at full scale may be a peak that was brought there on purpose.
- `silence` gives the silence at the head and at the tail, in samples and in
  seconds. With `silence_under`, a level in dBFS, a sample is silent where
  its magnitude is under it; with none, where it is exactly 0, and `digital`
  says so. With `min_silence`, a length that is taken as the nearest whole
  number of samples, the silent stretches inside of at least that length are
  counted and listed.
- With `start` and `end`, in seconds, a window is measured as a sound of its
  own: nothing outside it enters a number. `samples` says which samples were
  measured, and an end past the last sample is cut to it. A place in a
  result is counted from the first sample of the sound.
- `stream` says how the samples were read: the rate and the channels the
  reading gave, what decoded them, and how the stream stores a sample where
  the package knows.

A level has two decimals, by a logarithm of the package's own, so it is the
same under every runtime. A peak's level is rounded up and never down: a
peak is held against a ceiling, and one of −0.996 dB must not read as the
−1.00 it exceeds.

The channels are weighed for the loudness by the layout the stream names: 0
for a channel that carries low frequencies alone, 1.41 for a side channel,
and for a back channel 1.41 where the layout names no side channel and 1
where it names one; every other channel is 1. `loudness.weights` gives the
weights that were used, and `stream.channel_layout` the layout's word where
the stream names one the package knows. A stream of one or two channels that
names no layout is weighed 1 throughout.

Not every sound has a loudness and a range. Each that is missing is listed
under `not_run` with its reason, and nothing is padded to get a number:

- a sound shorter than one block of 400 milliseconds has no loudness, and one
  shorter than a window of 3 seconds no range (`too_short`);
- a sound with no block above −70 LUFS has no loudness, and one with no
  window of 3 seconds at or above it no range (`under_the_gate`);
- a stream of more than two channels that names no layout, and a stream that
  names one the package does not know, has neither, since which of its
  channels is a surround is not known (`unknown_layout`);
- a stream of fewer than 3,364 samples a second has neither: half the rate is
  then under the frequency the shelf of the K-weighting turns at
  (`low_rate`).

A threshold is the caller's, and none is built in. Each one a call gives is
answered under `thresholds`, with the number it was held against, as the
result gives it, and whether that meets it:

| Threshold         | Held against                                         |
| ----------------- | ---------------------------------------------------- |
| `target_loudness` | the integrated loudness, within `loudness_tolerance` |
| `max_true_peak`   | the true peak of all channels                        |
| `max_sample_peak` | the sample peak of all channels                      |

`loudness_tolerance` is 0 unless the call gives one. A threshold has two
decimals at most, as a level has, and the two are compared in whole
hundredths. A number that could not be taken, such as the loudness of a
click too short for a block, is answered with its reason and with no `met`:
what was not measured is not met. The answers stand in the order of the
table.

Where the samples come from:

- A PCM WAV's are read by the package itself, with no program: whole numbers
  of 8, 16, 24 and 32 bits and floating point of 32 and 64, in a RIFF or an
  RF64 file. The same file gives the same numbers on every machine. A WAV
  that does not fit itself is refused, naming what is wrong, and so is one of
  which a second reader would take other samples, such as one with two `data`
  chunks.
- Every other sound, and a WAV coded another way, is decoded by `ffmpeg`,
  which is asked for 64-bit floating point at the stream's own rate and in
  its own channels. The rate and the channels are those the decoding gave;
  where the file's header says otherwise, `stream.header` holds what it
  says.
- Of a stream `ffmpeg` decoded, `stream.lossy` says whether its codec loses
  information, where the package knows the codec: false for PCM, FLAC and
  ALAC, of which a correct decoder gives the samples that were stored, and
  true for the codecs that lose information however they are set, such as
  MP3, AAC, Vorbis and Opus. Unless it is false, the samples are the reading
  of the build under `programs`: another decoder, and another build, can
  give others. A WAV the package read itself has no `lossy`: its samples are
  the stored ones.
- Without `ffprobe` or `ffmpeg` the read still gives the kind and the size,
  and lists the samples under `not_run`; a PCM WAV is measured all the same.
  A decoding that failed is under `failed`, and what a program said of the
  file under `reported`. [Programs](programs.md) says how the package finds
  them.
- A stream has at most 8 channels and 192,000 samples a second, and a read
  holds at most 2,000,000,000 samples over its channels. A call has 300
  seconds; where they pass before the last sample, no measure is given, since
  a measure of a part would read as one of the whole.

No number says how a sound sounds.

The skill is [`media-audio`](../skills/media-audio/SKILL.md), shown as
`media-tools:media-audio` in Claude Code and `media-tools:audio` in Hermes. It
says which number answers which question, what a decoded sound can and cannot
promise, how a threshold is answered, and what no meter can say.

## Grants (`grants`)

Off by default. Delegates bounded writes for jobs where no person can answer;
see [Writes no one is there to approve](permissions.md#writes-no-one-is-there-to-approve).

| Tool                 | What it does                                             | Class          |
| -------------------- | -------------------------------------------------------- | -------------- |
| `media_grant_create` | ask a person to delegate one tool's writes within limits | administrative |
| `media_grant_read`   | list grants and their use, or read the usage log         | read           |
| `media_grant_revoke` | remove a grant so no more calls run under it             | overwrite      |

## Craft skills

Skills that document no tool. Four hold knowledge to decide with: which effect
is wanted, what to change, and how to tell that it worked. The vocabulary of
motion holds the names to say it in. None names a toolset, so no selection of
toolsets leaves them out, and where a tool of the package gives evidence a
skill names it as an option.

| Skill                                                                     | What it knows                                                                                                                                    |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`media-creative-direction`](../skills/media-creative-direction/SKILL.md) | what a direction says, how a reference is read, what a change must leave alone, how a result is made checkable, and how a critique tests a cause |
| [`media-visual-craft`](../skills/media-visual-craft/SKILL.md)             | what is read first in a picture, how type is set, text in Japanese, light on a surface, how marks, characters and sets hold, and an image brief  |
| [`media-motion-craft`](../skills/media-motion-craft/SKILL.md)             | how a move is timed and shaped, whether a cut joins or breaks, an interface on film, what an explanation carries, a shot brief, and a review     |
| [`media-sound-craft`](../skills/media-sound-craft/SKILL.md)               | what a sound tells, what a listener holds on to in music, how parts make room, a spoken line, speech in Japanese, an audio brief, and a review   |
| [`media-motion-vocabulary`](../skills/media-motion-vocabulary/SKILL.md)   | the name of each motion in a film, an animation or a clip: what a viewer sees or hears, its feel, what it is for, and what tells it apart        |

Claude Code shows `media-creative-direction` as
`media-tools:media-creative-direction`, and Hermes as
`media-tools:creative-direction`. The others follow the same way.
