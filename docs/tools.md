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

## Image (`image`)

On by default. Measures the pixels of a picture. It saves no file, so it is
registered under `read_only` too.

| Tool               | What it does                                                                                                                                       | Class |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `media_image_read` | `measure`: what a picture's pixels count: its alpha, where its content sits, its colors, what is left of a key color, how far it is from a palette | read  |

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

The skill is [`media-image`](../skills/media-image/SKILL.md), shown as
`media-tools:media-image` in Claude Code and `media-tools:image` in Hermes. It
says which number answers which question, what the numbers can and cannot
show of a cutout that kept a part of its background or lost a part of its
subject, and what a decoded picture can and cannot promise.

## Audio (`audio`)

On by default. Measures the samples of a sound, and writes a new sound from
one or several. The read saves no file, so it is registered under `read_only`
too; the write is not.

| Tool                 | What it does                                                                                                                                                                                                                             | Class |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `media_audio_read`   | `measure`: a sound's loudness and its range, its peaks and levels, its samples at full scale and its silence                                                                                                                             | read  |
| `media_audio_create` | writes a new sound from one or several: a range of it, with silence, fades or gain, brought to a level, reversed, with its channels, its rate, its pitch or its speed changed, looped to a length or with another sound joined, as a WAV | add   |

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

### Writing a new sound

`media_audio_create` writes one new sound from one or several, and never
changes a source. A source is one sound stream of a file, taken as the read
above takes it: a PCM WAV's samples by the package itself, and every other
sound's through `ffprobe` and `ffmpeg`, at the stream's own rate and in its
own channels. Where a file holds more than one sound stream, `stream` names
the one to take. `operations` lists what is done to the sound, in the order
it is done, each on the sound the one before it left: at most 16, and with
none the sound is written as it was read. No order is built in: a fade
before a reversal and a reversal before a fade are two sounds.

| Operation  | What it does                                                                          | Takes                                                  |
| ---------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `range`    | keeps the samples from a start up to the one before an end                            | `unit`, and `start`, `end` or both                     |
| `pad`      | puts silence before the sound, after it or both: samples of exactly 0                 | `unit`, and `before`, `after` or both                  |
| `fade`     | multiplies the first samples, or the last, by a curve                                 | `direction`, `unit`, `length`, `curve`                 |
| `gain`     | multiplies every sample by one number                                                 | `decibels`                                             |
| `level`    | brings the sample peak, the true peak or the loudness to a target by one gain         | `measure`, `target`, and `max_true_peak` for a ceiling |
| `reverse`  | puts the samples in the opposite order, the channels of each where they are           | nothing                                                |
| `channels` | changes the channels by a matrix                                                      | `matrix`                                               |
| `rate`     | brings the sound to another sample rate: its pitch and its duration stay              | `sample_rate`                                          |
| `pitch`    | moves the pitch by resampling: the rate stays, and the duration changes               | `semitones`                                            |
| `speed`    | makes the sound go faster or slower at the same pitch                                 | `factor`                                               |
| `loop`     | repeats the sound to a length, crossfaded at each repetition where a call says so     | `unit`, `length`, and `crossfade` with its `curve`     |
| `append`   | joins the sound of another file to the end, after a gap of silence where one is given | `path`, and `stream`, and `gap` with its `unit`        |

- A place and a length are given in the operation's `unit`: `seconds`, or
  `samples`, counted in one channel. It is required wherever an operation
  gives one, and none is assumed. A time becomes the nearest sample at the
  rate the sound has at that step, a tie going to the later, once. In
  samples a place is exact, and it has to be a whole number.
- A range holds the samples from `start` up to the one before `end`. One with
  no `start` starts at the first sample, and one with no `end` runs to the
  last. An end past the last sample is cut to it, which the result says with
  `end_cut`, and a range that holds no sample is refused.
- A fade runs `in` over the first samples of the sound or `out` over its
  last, for a `length`, along a `curve`: `linear`, `quarter_sine` or
  `half_cosine`. A sample takes the curve at its center, so none is
  multiplied by exactly 0, and a fade out is a fade in run backward. Of one
  length, a fade in and a fade out along `linear` or `half_cosine` add up to
  1 at every sample, and along `quarter_sine` their squares do: the first two
  keep the level where a sound is crossfaded into one like it, and the third
  where the two are unlike. None is a default. A fade longer than the sound
  is refused.
- A gain of `decibels`, from −200 to 200, multiplies every sample by ten to
  the power of a twentieth of it. Nothing is limited and nothing compressed,
  so a gain leaves the dynamics as they were, and a sample it brings past
  full scale stays past it.
- A `level` measures the sound, finds one gain and measures what the gain
  makes of it: `measure` says what is brought to the `target`, the sample
  peak (`peak`, in dBFS), the true peak (`true_peak`, in dBTP) or the
  integrated loudness (`loudness`, in LUFS), each as the read above gives it.
  The gain is the target less the measure before, a whole number of
  hundredths of a decibel, and a hundredth less for as long as a peak would
  read past its target, so a peak after it never does. A peak that lies on
  a hundredth takes that hundredth less for most targets, and one at full
  scale lies on one. With `max_true_peak`, a ceiling beside a target of the
  peak or of the loudness, the gain stops where the true peak would pass
  the ceiling: the operation gives the true peak before and after
  (`true_peak_before`, `true_peak_after`), and says with `limited_by` where
  the ceiling held the gain. It gives its `measure_before`, the `decibels`
  it applied, its `measure_after` and whether the target was `reached`,
  which is within a hundredth of it. Nothing but the one gain is applied:
  no limiter and no compression, so a loudness that the peaks of a sound
  keep out of reach under a ceiling stays out of reach, and the result says
  by how much.
  - A sound of zeros has no peak to bring to a level, and a sound has no
    loudness where the read gives none: each is refused. So is a loudness of
    −70 LUFS or under as a target, since the measure leaves out what lies
    under that, a gain that would leave the sound no loudness under a
    ceiling, and a level that takes a gain past the 200 dB a `gain` goes to.
  - A loudness can miss its target with no ceiling too. The measure leaves
    out every block under −70 LUFS, so where the gain brings blocks over
    that or under it, the loudness after is not the loudness before and the
    gain. Where it then lies more than a hundredth from the target, the
    operation says `reached: false` with what it measured, and a second
    `level` after it starts from there.
  - The level is of the sound as it is held at that step. A later operation
    changes it, and so does the file, which rounds each sample once, to a
    whole number or to 32-bit floating point: a peak of the file can read a
    hundredth past the level, and more where a peak of whole numbers lies
    low. `files` gives what the file reads, which is the number to hold to
    what a destination asks.
- A change of channels goes by a `matrix`. `mean` makes one channel of two,
  half of their sum, and `copy` makes two of one. `bs775_stereo` and
  `bs775_mono` make two channels or one of a left, a right, a centre and one
  pair of surrounds, at the back or at the side, by the coefficients ITU-R
  BS.775-4 prints, and leave a channel of low frequencies out, as its
  equations do. A sound of other channels than the matrix takes is refused,
  naming its own. A sum can pass full scale, and nothing is scaled to keep it
  under: the operation gives the RMS level of the whole sound before and
  after it.
- A `rate` brings the sound to `sample_rate` samples a second, and a `pitch`
  moves its pitch by `semitones`, both through one filter of the package's
  own, which a result names under `resampler`: `kaiser_sinc_64`, a sinc
  under a Kaiser window that reaches 64 samples to each side.
  - After a `rate` the sound has the same pitch and the same duration: so
    many samples a second more or fewer, and what lay over half the lower of
    the two rates filtered out. An operation after it takes its seconds at
    the new rate, and the file is written at it.
  - A `pitch` reads the sound faster or slower and keeps the rate, so the
    duration is divided by two to the power of a twelfth of the semitones:
    12 up halves it, and 12 down doubles it. Going up, what would pass half
    the rate is filtered out first.
  - Measured of the filter: a tone up to 0.9 of half the lower rate comes
    out within 0.01 dB, one at 0.936 of it 3 dB down, and what lies over
    half the lower rate 100 dB down and more.
    [The conventions](conventions.md#numbers) give it whole. The sound's
    ends stand against silence, and nothing is scaled: a sound at full scale
    can come out past it, which a file of whole numbers refuses and `files`
    shows.
  - A rate the sound already has, and a pitch moved by 0, change nothing,
    and the operation then names no `resampler`. A change that lowers the
    rate, or raises the pitch, by a factor of more than 256 is refused.
- A `speed` makes the sound go `factor` times as fast, from 0.5 to 2, and
  keeps its pitch: the duration is divided by the factor. The method is
  WSOLA, which a result names under `method`: the result is made of frames
  of the sound, 50 ms each, taken where each fits the one before it and
  crossfaded over 25 ms. It moves every channel alike. The result holds the
  nearest whole number of samples to the sound's over the factor. Its last
  frames can lie up to 25 ms past where the factor puts them, and so past
  the sound's end: the result can end in a short silence. A sound shorter
  than 25 ms is not changed in speed: its own samples come out, cut short
  for a faster speed, and followed by silence, or by a part of them again,
  for a slower one.
  - It is the change of duration that keeps the pitch, where a `pitch`
    changes both. A `pitch` and a `speed` of the same step, one after the
    other, change the pitch and leave the duration: 12 semitones up and a
    `speed` of 0.5.
  - It fits one voice or one instrument best. A sharp attack can come out
    twice or go missing, and several voices at once can warble, since one
    place has to fit them all. [The conventions](conventions.md#numbers)
    say how a frame's place is found, and what was measured of it.
  - Finding the places is most of the work, and it grows with the rate: a
    second of the result takes over three times the work at 96,000 samples a
    second that it takes at 48,000, and thirteen times at 192,000. A sound of
    one channel near the most samples a tool writes can take more than a
    call has there, and the call then writes nothing.
    [The limits](conventions.md#limits) say what was measured.
- A `loop` repeats the sound until `length` is reached and cuts the last
  repetition there. With a `crossfade`, each repetition comes in along the
  `curve` over the end of the one before, which goes out along the same
  curve: half of the sound at most, and one sample at least. With none, the
  repetitions follow one another as they are, and the call names no curve.
  - `linear` and `half_cosine` keep the level where the end of the sound is
    like its start, and `quarter_sine` where the two are unlike.
  - The operation gives its `seams`: how many there are, the largest step
    from one sample to the next across any of them, and of each where it
    starts, where it ends and its own largest step. A large step is a break
    in the wave, which can be heard as a click. What is large depends on the
    sound, whose own steps no tool here gives: the seams of two ways of
    looping one sound can be held against each other. A small step does not
    show that the loop is seamless: the level, the pitch and the color can
    still break there.
- An `append` reads another file and puts its sound after the last sample,
  after a `gap` of silence where the call gives one. The two must have one
  rate and one number of channels, or the call is refused, naming both:
  nothing is resampled or mixed down that the call does not list. A channel
  of the second follows the channel of the first in its place, and the sound
  keeps the names the first gave.
- Nothing in an operation has a default but what changes nothing: a `gap` is
  none unless given, and a `pad` puts no silence on the side it does not
  name. A field an operation does not use is refused, as is one it needs and
  lacks.
- The arithmetic is the package's own, on samples kept as 64-bit numbers from
  one operation to the next: nothing is rounded to a format before the file
  is written. From the same samples the same call gives the same samples on
  every machine and under every runtime. A WAV's samples are the same
  everywhere, and those `ffmpeg` decoded are that build's, as the read above
  says of them. [The conventions](conventions.md#numbers) give each rule to
  the sample.

`format` says which type is written, and none is a default. `wav` is written
by the package itself, with no program: a RIFF file with no time and no name
in it, of whole numbers of 16 or of 24 bits (`stored` `whole`, with `bits`)
or of 32-bit floating point (`stored` `floating`). How a sample is stored is
required, and is never taken from the source. A whole number is the nearest
to the sample, a half going away from zero, and no dither is added, which
`dither` says. A sound with a sample past full scale is refused for whole
numbers, naming how many there are and the peak, since such a file would cut
them off without a word: a gain brings the sound under full scale, and
floating point holds it as it is. The file is read back before it is kept,
and held to every sample that went in.

The file goes into a new folder, `<output_dir>/audio/<time>/`, as
`<name>.wav`, with `audio` for the name where the call gives none, and with
`record.json` beside it. A `name` is of lowercase letters, digits, `-` and
`_`, from a letter or a digit on, and has at most 40 characters. A second
call makes a second folder.

- `sources` gives each sound the file was made from, the call's own first and
  then the one each `append` joined: its path, its kind, its `stream` as the
  read gives one, the samples it gave and what a program said of it. A file a
  call reads twice stands there twice, and once in the record, which names
  files and not their uses.
- `operations` gives each operation as it ran, with the samples and the
  seconds the sound holds after it. Beside what the call gave, a `range`
  gives its `start_sample`, and its `end_sample` where it gives an end, a
  `pad` its `before_samples` and `after_samples`, a `fade` its
  `length_samples`, and an `append` its `gap_samples` and the `source` it
  joined: what each time came to. A `level` gives its `measure_before` and
  its `measure_after`, the `decibels` it applied and whether the target was
  `reached`, with a ceiling `true_peak_before` and `true_peak_after`, and
  `limited_by` where the ceiling held the gain. A `channels` gives the
  channels it left, the word of their layout, and `rms_before` and
  `rms_after`. A `rate` and a `pitch` give the `resampler` the samples went
  through, a `speed` its `method`, and a `loop` its `length_samples`, its
  `crossfade_samples`, its `period_samples` and its `seams`.
- `files` gives of the one file its `kind`, told from its bytes, its
  `stream`, and what the read above measures of a sound: `samples`, `peak`,
  `true_peak`, `rms`, `loudness`, `loudness_range`, `channels`, `full_scale`
  and `silence`, all taken from the file as it was read back. A loudness or a
  range the sound does not give is under `not_run`, as the read lists it.
  Silence here is samples of exactly 0: silence under a level, a window and a
  threshold are for `media_audio_read` to answer of the file.

A call that cannot run is refused before anyone is asked: operations or a
format that cannot be executed, an output directory that does not qualify, a
source that is not there or holds no sound, a WAV the package reads whose
header gives no sample, more samples than a tool holds or no stream of the
number the call asks for, and, for a source the package does not read itself,
a program that is missing or whose build lacks what reading it needs. What an
operation refuses of the sound it is given, such as a fade longer than the
sound, is refused when the call runs. What fails the opening or the reading
of a sound an `append` joins names the operation by its place, before the
call runs and while it does. A WAV is made into a WAV with no program
installed. A sound keeps to 8 channels, 192,000 samples a second and
400,000,000 samples over its channels at every step, and a call whose 300
seconds pass before its file is written fails and writes nothing. Where a
program fails on a source, the call fails with what the program said under
`details.reported`: excerpts, which are data.

The skill is [`media-audio`](../skills/media-audio/SKILL.md), shown as
`media-tools:media-audio` in Claude Code and `media-tools:audio` in Hermes. It
says which number answers which question, what a decoded sound can and cannot
promise, how a threshold is answered, and what no meter can say. Of a new
sound it says what the write takes from the request and what it leaves to
the ear.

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
