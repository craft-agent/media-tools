# Call fixtures

Small WAVs, calls of `media_audio_create` on them, and the WAV each call must
give, byte for byte, for the tests of the tool (`../make.fixtures.test.ts`).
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
- A gain of these calls is a whole power of ten alone, which is that power
  itself. The package's number for any other gain can lie a few last digits
  from the power, which the edit fixtures hold with a tolerance; here every
  byte is held.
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

| Source | Channels                            | Frames | Samples a second | Its samples                                                          |
| ------ | ----------------------------------- | ------ | ---------------- | -------------------------------------------------------------------- |
| `two`  | 2, named none                       | 2,000  | 44,100           | whole numbers of 16 bits: the upper 16 bits of `v(c, n)`             |
| `one`  | 1, named none                       | 400    | 8,000            | whole numbers of 16 bits: the upper 16 bits of `v(c, n)`             |
| `six`  | `FL`, `FR`, `FC`, `LFE`, `BL`, `BR` | 300    | 48,000           | whole numbers of 24 bits: the upper 24 bits of `v(c, n)`             |
| `pair` | 2, named none                       | 500    | 44,100           | 32-bit floating point: three quarters of `v(c + 2, n + 6) / 2³¹ − 1` |

## What is kept

`cases.json` holds the sources and the calls, one to a line, as the script
wrote it. A call has a `name`, its `args` as the tool takes them, with each
file by its name in `sources/`, the `lengths` the sound has after each
operation, in samples of one channel, and what the written file holds: its
`rate`, its `channels`, its `frames` and its `bytes`. `expected/<name>.wav`
is the file the call must write.

| Call                     | What it shows                                                                                                                                         |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `as-read-24`             | 16 bits written as 24: the form that names its channels, with a mask of none                                                                          |
| `as-read-floating`       | six named channels written as floating point, their mask kept                                                                                         |
| `as-read-16-of-floating` | floating point written as 16 bits: each sample rounded once                                                                                           |
| `odd-24`                 | a range of 33 samples of one channel written as 24 bits: an odd count of bytes, and the byte of padding after it                                      |
| `one-way`, `other-way`   | a range, a fade in, a gain, a reversal and silence, in seconds, and the same five in another order: two files of one length                           |
| `in-samples`             | a range, a fade out and silence before, in samples                                                                                                    |
| `ties`                   | a range whose two times lie halfway between two samples, at 312.5 and at 387.5: each goes to the later                                                |
| `fades`                  | a fade along a straight line over the whole sound and a fade out along a quarter of a sine, between a gain down and a gain up by a whole power of ten |
| `stereo-of-six`          | `bs775_stereo` of six channels, whose sums pass full scale, brought under it by a gain and written as 24 bits: a left and a right, named              |
| `mono-of-six`            | a range and `bs775_mono`, written as floating point: one channel, which the plain form is taken to name the centre                                    |
| `mean-then-copy`         | two channels made one and that one made two                                                                                                           |
| `append-gap`             | a range of one sound and another joined to it after a gap in seconds, of 16 bits and of floating point, written as floating point                     |
| `append`                 | a sound of 16 bits joined to one of floating point with no gap, reversed and written as 24 bits                                                       |
