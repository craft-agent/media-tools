# Call fixtures

Small WAVs, calls of `media_audio_create` on them, and the WAV each call must
give, byte for byte, for the tests of the tool (`../make.fixtures.test.ts`):
the file itself, or its SHA-256 where a file of the same kind is kept already.
None comes from a third party, and none was written by this package's code. A
script laid each source out byte by byte, and worked out what every call
gives of it from [`docs/conventions.md`](../../../../../docs/conventions.md):
how a WAV is laid out, how a time becomes a sample, how a sound is changed,
and how a sample becomes a whole number. It is a second reading of the
conventions that shares no code with the package, and the tool is held to it
from the bytes it reads to the bytes it writes.

| Program | Version                                |
| ------- | -------------------------------------- |
| Python  | 3.14, for the sources and what is kept |

## How each file was worked out

- A source's samples are the ones the script chose, so what a reader takes of
  it is known without one: whole numbers of 16 and of 24 bits over full
  scale, and for floating point the nearest 32-bit number to a pattern. The
  channels a source names are the ones its header gives a mask for.
- A time becomes the nearest sample at the rate the sound has at that step,
  a tie going to the later one, in 64-bit numbers: the product of the two,
  and what lies past its whole part held against a half.
- An operation is the one of "How a sound is changed", in 64-bit numbers, as
  the [edit fixtures](../../edit/fixtures/README.md) work each out. Python's
  64-bit numbers add, multiply, divide and take a square root as JavaScript's
  do, so each sample is the number the package must have before it is
  written.
- A `gain` of these calls is a whole power of ten alone, which is that power
  itself. The package's number for any other gain can lie a few last digits
  from the power, which the edit fixtures hold with a tolerance; here every
  byte is held.
- A `level` is reached by one gain: the target less the measure before, each
  to two decimals, and under a ceiling at most the ceiling less the true peak
  before. A sample peak is the largest magnitude. A true peak is the larger of
  that and of what the 48 coefficients of ITU-R BS.1770-5, Annex 2, give
  between the samples, in whole numbers. Both are exact, and their level is
  taken with a logarithm of 60 decimal digits and rounded up. The loudness
  takes the two filters of the K-weighting in their plain direct form, with
  the platform's own logarithm and tangent, and the gates as the
  Recommendation writes them. The gain's number is ten to the power of a
  twentieth of its decibels, to 60 digits, as the nearest 64-bit number.
- The package's number for such a gain can lie a few last digits from the
  script's, so the script stops where that could show: no measure of these
  calls lies within a millionth of a decibel of where two readings would
  round it apart, and no sample of a written file lies within a hundred
  times that difference of where it would be written as another whole
  number. With that, every byte is held here too.
- A change of rate and a change of pitch go through the one filter the
  conventions give, each step in 64-bit numbers and in the order written
  there, as the [edit fixtures](../../edit/fixtures/README.md) work it out:
  each sample is the number the package must have, so every byte is held.
- A change of speed and a loop are those of the conventions, as the edit
  fixtures work them out, with the seams of a loop: where each starts, where
  it ends, and the largest step across it.
- A whole number is the sample times two to the power of its bits less one,
  by exact fractions, a half going away from zero, and one more than the
  largest value written as the largest. A sample of 32-bit floating point is
  the nearest number that format has.
- The file is laid out as the conventions give it for what it holds: the
  plain form or the one that names its channels, a `fact` chunk for floating
  point, and a byte of padding after an odd count of bytes.

## The sources

`sources/<name>.wav`, with the pattern `v(c, n)` of the
[sample fixtures](../../../samples/fixtures/README.md), taken of channel
`c mod 8`:

| Source  | Channels                            | Frames | Samples a second | Its samples                                                                         |
| ------- | ----------------------------------- | ------ | ---------------- | ----------------------------------------------------------------------------------- |
| `two`   | 2, named none                       | 2,000  | 44,100           | whole numbers of 16 bits: the upper 16 bits of `v(c, n)`                            |
| `one`   | 1, named none                       | 400    | 8,000            | whole numbers of 16 bits: the upper 16 bits of `v(c, n)`                            |
| `six`   | `FL`, `FR`, `FC`, `LFE`, `BL`, `BR` | 300    | 48,000           | whole numbers of 24 bits: the upper 24 bits of `v(c, n)`                            |
| `pair`  | 2, named none                       | 500    | 44,100           | 32-bit floating point: three quarters of `v(c + 2, n + 6) / 2³¹ − 1`                |
| `noise` | 1, named none                       | 4,000  | 8,000            | whole numbers of 16 bits at a quarter of full scale: the upper 14 bits of `v(c, n)` |

## What is kept

`cases.json` holds the sources and the calls, one to a line, as the script
wrote it. A call has a `name`, its `args` as the tool takes them, with each
file by its name in `sources/`, the `lengths` the sound has after each
operation, in samples of one channel, and what the written file holds: its
`rate`, its `channels`, its `frames` and its `bytes`. `expected/<name>.wav`
is the file the call must write, and a call with a `sha256` has no such file:
the file it must write is told by that hash. A call with a `level` has two
things more: under `levels`, by the operation's place from 0, what the
operation says of itself (the measure before and after, the gain, whether the
target was reached, and with a ceiling the true peak before and after and
whether the ceiling held the gain), and under `measured` what a read gives of
the file as written, which rounds each sample once more: its sample peak, its
true peak, and its loudness where it is long enough to have one. A call with
a `loop` has, under `seams`, by the operation's place from 0, the seams the
operation gives: how many, the largest step across any, and each of them.

| Call                      | What it shows                                                                                                                                         |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `as-read-24`              | 16 bits written as 24: the form that names its channels, with a mask of none                                                                          |
| `as-read-floating`        | six named channels written as floating point, their mask kept                                                                                         |
| `as-read-16-of-floating`  | floating point written as 16 bits: each sample rounded once                                                                                           |
| `odd-24`                  | a range of 33 samples of one channel written as 24 bits: an odd count of bytes, and the byte of padding after it                                      |
| `one-way`, `other-way`    | a range, a fade in, a gain, a reversal and silence, in seconds, and the same five in another order: two files of one length                           |
| `in-samples`              | a range, a fade out and silence before, in samples                                                                                                    |
| `ties`                    | a range whose two times lie halfway between two samples, at 312.5 and at 387.5: each goes to the later                                                |
| `fades`                   | a fade along a straight line over the whole sound and a fade out along a quarter of a sine, between a gain down and a gain up by a whole power of ten |
| `stereo-of-six`           | `bs775_stereo` of six channels, whose sums pass full scale, brought under it by a gain and written as 24 bits: a left and a right, named              |
| `mono-of-six`             | a range and `bs775_mono`, written as floating point: one channel, which the plain form is taken to name the centre                                    |
| `mean-then-copy`          | two channels made one and that one made two                                                                                                           |
| `level-peak`              | the sample peak brought to −1 dBFS: the true peak of the file reads past full scale                                                                   |
| `level-true-peak`         | the true peak brought to −1 dBTP                                                                                                                      |
| `level-loudness`          | the loudness brought down to −23 LUFS                                                                                                                 |
| `level-under-a-ceiling`   | the loudness brought to −14 LUFS under a ceiling of −1 dBTP the gain stays clear of                                                                   |
| `level-held-by-a-ceiling` | a loudness of −2 LUFS that a ceiling of −1 dBTP keeps out of reach: the gain stops at the ceiling, and the target is not reached                      |
| `level-then-fade`         | a range too short for a loudness, its peak held by a ceiling under what the target takes, and a fade after it: the file reads under the level         |
| `rate-up`                 | a sound brought from 44,100 to 48,000 samples a second, under full scale first, and a fade out of a hundredth of a second, counted at the new rate    |
| `rate-down`               | floating point brought from 44,100 to 22,050 samples a second                                                                                         |
| `rate-then-join`          | a sound of 8,000 samples a second brought to 44,100, its one channel made two, and a sound of that rate joined to it                                  |
| `pitch-octave-down`       | a pitch an octave down: twice the samples at the same rate, written as 24 bits                                                                        |
| `pitch-fifth-up`          | six named channels a fifth up, each through the filter alike, their names kept                                                                        |
| `speed-faster`            | a sound one and a half times as fast at the same pitch, written as 16 bits                                                                            |
| `speed-slower-pair`       | two channels at three quarters of the speed, moved alike                                                                                              |
| `loop-crossfade`          | a sound looped to a fifth of a second, each repetition crossfaded over a hundredth of a second along `half_cosine`: four seams                        |
| `loop-plain`              | a loop with no crossfade, written as 24 bits: a seam wherever the sound starts again                                                                  |
| `loop-then-speed`         | a range looped with a crossfade along a straight line, then made faster                                                                               |
| `append-gap`              | a range of one sound and another joined to it after a gap in seconds, of 16 bits and of floating point, written as floating point                     |
| `append`                  | a sound of 16 bits joined to one of floating point with no gap, reversed and written as 24 bits                                                       |
