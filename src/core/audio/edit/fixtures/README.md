# Edit fixtures

Small sounds, and what each operation on a sound must give of them, for the
tests of the operations (`../fixtures.test.ts`). None comes from a third
party, and none was written by this package's code. A script wrote each sound
sample by sample, and worked out what every operation gives of it from "How a
sound is changed" in [`docs/conventions.md`](../../../../../docs/conventions.md).
It is a second reading of the conventions that shares no code with the
package, and the package's arithmetic is held to it.

| Program | Version                               |
| ------- | ------------------------------------- |
| Python  | 3.14, for the sounds and what is kept |

## How each result was worked out

- An operation that only moves samples (a range, silence, a reversal, a
  joining, the matrix `copy`) gives the samples themselves.
- A fade multiplies a sample by its curve at `(i + 1/2) / n`, in 64-bit
  numbers, each curve that is no straight line taken from its lower half. The
  sine is the series the conventions give, nested from the smallest term on:
  `x (1 − x²/(2·3) (1 − x²/(4·5) (… (1 − x²/(26·27)))))`.
- A gain multiplies by ten to the power of a twentieth of its decibels. The
  twentieth is a 64-bit number, and the power was taken of it with 60 decimal
  digits and brought to the nearest 64-bit number.
- A matrix adds its terms in the order the conventions write them, in 64-bit
  numbers.
- The mean of the squares of a sound is added in the order its samples stand
  in, in 64-bit numbers.
- A change of rate and a change of pitch go through the one filter the
  conventions give, each step in 64-bit numbers and in the order written
  there: the kernel from the sine's series and the series of the Bessel
  function, its rows at whole phases, the place of each new sample (in whole
  numbers for a change of rate, as the product of its count and the step for
  a change of pitch), the two sums from the oldest sample on, and the
  straight line between them. The step of a pitch is 2 for each whole octave
  times ten to the power of what is left, by the series the package's own
  exponential is, in its order.
- A change of speed is the one of the conventions, each step in 64-bit
  numbers and in the order written there: the hop and the sums of the first
  pass from the rate, the place of each frame by the two passes of the
  search on the sum of the channels, and each hop as a crossfade along
  `half_cosine`.
- A loop puts each repetition over the end of the one before along its
  curve, each sample at its center as a fade takes it, the sample of the one
  before times its weight first. A seam's largest step is the largest
  magnitude of the difference of two neighbouring samples from the one
  before the seam to the one after it, over every channel.
- Several operations in a row each take what the one before left.

Python's 64-bit numbers add, multiply, divide and take a square root as
JavaScript's do, so a result of those alone is the number the package must
give, bit for bit, and a case holds it so: its `within` is 0.

A gain that is no whole power of ten is not held so. The package's
exponential is a series of its own, and its number is not always the nearest
one to the power. Measured at 60,001 gains, every 0.005 dB from −150 to
150 dB, it is the nearest at 40.3% of them, one last digit from it at 45.5%,
two at 11.8%, and three to five at 2.4%: at most 2.99 parts in 2⁵² of the
number, at −120.375 dB. A sample of such a gain is held to within `within`
parts in 2⁵² of the kept sample: four, for the three of the number and what
the two products round, and one more for each fade after the gain, which
rounds again. No case has another gain or a change of channels after such a
gain: another gain lies as far off again, and the terms of a sum can cancel,
which leaves what they were off by a far larger part of the sum.

## The sounds

`sounds/<name>.f64` holds a sound's samples as the sample fixtures keep them
([`../../../samples/fixtures/README.md`](../../../samples/fixtures/README.md)):
64-bit floats with the smallest byte first, the channels of a frame one after
another. With that README's pattern `v(c, n)`, taken of channel `c mod 8`:

- a sample of 24 bits is the upper 24 bits of `v` as a whole number, over
  8,388,608;
- a sample of 53 bits is `v(c, n)` followed by the upper 21 bits of
  `v(c + 3, n + 5)`, as a whole number of 53 bits less 2⁵², over 2⁵². A sum
  of samples of 24 bits mostly comes out the same number whatever order its
  terms are added in; a sum of these shows the order.

Every sample is from −1 up to 1.

| Sound             | Channels                            | Frames | Samples a second | Its samples                                                                                      |
| ----------------- | ----------------------------------- | ------ | ---------------- | ------------------------------------------------------------------------------------------------ |
| `one`             | 1, named none                       | 9      | 8,000            | 24 bits of `v(c, n)`                                                                             |
| `two`             | `FL`, `FR`                          | 8      | 44,100           | 24 bits of `v(c, n)`                                                                             |
| `three`           | 3, named none                       | 5      | 48,000           | 24 bits of `v(c, n)`                                                                             |
| `six`             | `FL`, `FR`, `FC`, `LFE`, `BL`, `BR` | 7      | 48,000           | 24 bits of `v(c, n)`                                                                             |
| `five-side`       | `FL`, `FR`, `FC`, `SL`, `SR`        | 4      | 96,000           | 24 bits of `v(c, n)`                                                                             |
| `six-moved`       | `FC`, `LFE`, `BR`, `FL`, `BL`, `FR` | 3      | 48,000           | 24 bits of `v(c, n)`                                                                             |
| `pair`            | `BL`, `BR`                          | 5      | 44,100           | 24 bits of `v(c + 2, n + 6)`                                                                     |
| `unnamed-pair`    | 2, named none                       | 3      | 44,100           | 24 bits of `v(c + 4, n + 12)`                                                                    |
| `six-fine`        | `FL`, `FR`, `FC`, `LFE`, `BL`, `BR` | 40     | 48,000           | 53 bits of `v(c, n)`                                                                             |
| `pair-fine`       | 2, named none                       | 12     | 48,000           | 53 bits of `v(c + 1, n)`                                                                         |
| `long`            | 1, named none                       | 240    | 48,000           | 24 bits of `v(c, n)`                                                                             |
| `long-pair`       | `FL`, `FR`                          | 180    | 44,100           | 53 bits of `v(c + 1, n)`                                                                         |
| `long-low`        | 1, named none                       | 60     | 8,000            | 24 bits of `v(c + 3, n + 9)`                                                                     |
| `wave-low`        | 1, named none                       | 600    | 2,000            | the sawtooth and a sixteenth of 24 bits of `v(c, n)`                                             |
| `wave`            | `FL`, `FR`                          | 1,500  | 12,000           | the same                                                                                         |
| `wave-high`       | 1, named none                       | 4,000  | 48,000           | the same                                                                                         |
| `ticks`           | 2, named none                       | 22     | 10               | a quarter of 24 bits of `v(c, n + 309)` at every other frame, and 0 between                      |
| `runs`            | 3, named none                       | 800    | 9,001            | 0 but for four runs of 20 frames of 53 bits, given below                                         |
| `wave-9001`       | 2, named none                       | 10,125 | 9,001            | a sawtooth of 48 frames, and 3 more for each channel on, and a sixteenth of 24 bits of `v(c, n)` |
| `bursts`          | 2, named none                       | 4,580  | 15,001           | a quarter of 24 bits of `v(c, n + 671)` for 375 frames and 0 for 375, by turns                   |
| `bursts-of-three` | 3, named none                       | 10,232 | 15,001           | half of 24 bits of `v(c, n + 730)` for 750 frames and 0 for 750, by turns                        |
| `turns`           | 2, named none                       | 1,128  | 9,000            | half of 24 bits of `v(c, n mod 225)`                                                             |
| `wave-15001`      | 2, named none                       | 4,443  | 15,001           | a sawtooth of 16 frames and a sixteenth of 24 bits of `v(c, n)`                                  |

`long` and `long-pair` are longer than the filter of a change of rate reaches
to both sides, which is 64 samples each way where it is not stretched, so
some of their new samples are made of the sound alone. `long-low` is shorter
than one side of it: each of its new samples reaches past an end, where the
filter takes zeros.

The three named `wave` repeat, so that one place of them fits another, and
are several hops long for a change of speed: a sample is a sawtooth of 48
frames, and 7 more for each channel on, that rises in steps of 1/32 from as
many of them under 0 as half its frames, brought down to a whole number: from
−3/4 in the first channel and from −27/32 in the second. A sixteenth of the
pattern's 24 bits lies over it. At 2,000 samples a second a hop is 50 samples
and the first pass of the search is on every sample; at 12,000 it is on sums
of 2, and at 48,000 on sums of 8.

The last seven tell one reading of the search for a frame's place from
another. They were found by changing the package's code of the search one
line at a time, as a bound moved by a sample, a tie turned the other way or a
sum added from its other end, and looking for the fewest sounds of which
every such change that alters a sample alters a result. Their sawtooth is the
one above, of the frames their row gives.

- At 10 samples a second 25 ms come to no sample, and a hop is one.
- At 9,000 and at 9,001 a hop is 225 samples and a sum of the first pass is
  of 2. The first of the two rates lies on the tie between sums of 1 and of
  2, and `turns` repeats every hop.
- At 15,001 a hop is 375 samples and a sum is of 3.
- `runs` holds four runs of 20 frames. With `x`, `y` and `z` an eighth of the
  53 bits of `v(0, i)`, `v(1, i)` and `v(2, i)`, for `i` from 0 to 19: frame
  `350 + i` holds `(x, y, z)`, frame `219 − i` holds `(z, y, x)`, frame
  `470 + i` holds `(3x, 3y, 3z)` and frame `509 − i` holds `(3z, 3y, 3x)`. A
  run and the same run turned around, in its frames and in its channels, come
  to sums that differ by the order they are added in.

## What is kept

`cases.json` holds the sounds and the cases, one to a line, as the script
wrote it. A case names its operation (`op`), the sound it is of (`source`) and
the operation's arguments (`args`), in frames; and what the result must be:
its `channels`, the `names` of its channels where it names them, its `frames`,
and its samples in `expected/<name>.f64`, kept as the sounds are. A change of
channels has `mean_squares` too: the mean of the squares of every sample
before it and after it. A case that leaves the sound at another rate than its
source's has that `rate`. A case with a `sha256` keeps no samples: its result
is told by the SHA-256 of the samples as a file of them would hold them. A
`loop` has its `seams` too: how many, the largest step across any, and of
each its `start`, its `end` and its `largest_step`. A case of the operation
`chain` has `steps`, each an operation with its arguments, in their order.

| Operation | Cases | What they show                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `range`   | 5     | a range inside a sound, one with no end, an end past the last sample, the whole sound, and one frame of six channels                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `pad`     | 4     | silence before, after and both, and none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `fade`    | 36    | each curve, in and out, over 1 to 40 frames of one, two and six channels: a fade of one sample, of a whole sound, and of an odd and an even length                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `gain`    | 8     | no gain, whole powers of ten up and down, and five gains that are none, one of them the gain, of those measured, whose number lies farthest from the nearest one to the power                                                                                                                                                                                                                                                                                                                                                                                                  |
| `reverse` | 4     | one, two, three and six channels, an odd and an even number of frames                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `matrix`  | 13    | `mean` of two channels named three ways and of samples of 53 bits, `copy`, and the two matrices of BS.775 of a sound with and without low frequencies, with the side pair, with its channels in another order, and of samples of 53 bits                                                                                                                                                                                                                                                                                                                                       |
| `append`  | 4     | no gap and a gap, a second sound that names other channels, a first that names none, and a sound after its like                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `rate`    | 9     | down and up by 160 to 147, up and down by 6, to half and to twice, down by one sample a second in 44,100, down by 240 to one sample, and the rate the sound has, which changes nothing                                                                                                                                                                                                                                                                                                                                                                                         |
| `pitch`   | 8     | an octave up and down, which are steps of exactly 2 and a half, two octaves up, a fifth up, three and a half semitones down, a hundredth of one up, thirty and a quarter down, and none, which changes nothing                                                                                                                                                                                                                                                                                                                                                                 |
| `speed`   | 18    | twice and half as fast, faster and slower by less, at a search of every sample and on sums of 2 and of 8; a sound shorter than a hop; six channels moved alike; a factor of 1, which changes nothing; and seven that tell readings of the search apart: a hop of one sample, a count of new samples on a tie and places that tie; the order a sum is added in; the ends of the tolerance in both passes; the last sum of a sound and its first sample in the frame after; and the place at which a sound goes on as it is, at the first place of the tolerance and at its last |
| `loop`    | 8     | no crossfade; each curve; a crossfade of half the sound; a length shorter than the sound, which has no seam; a length that ends inside a seam; and six channels                                                                                                                                                                                                                                                                                                                                                                                                                |
| `chain`   | 9     | five operations one way and the same five another way, which give two sounds of one length; a change of channels between a range, a fade and a joining; two channels of one and back; a range of a range with a sound joined to it; a range, a fade and silence counted in the samples a change of rate left; a change of pitch, a reversal, a change of rate and a gain; a change of speed, a fade and a reversal; and a range slowed to half and silence before it                                                                                                           |
