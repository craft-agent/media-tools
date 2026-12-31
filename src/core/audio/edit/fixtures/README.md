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

| Sound          | Channels                            | Frames | Samples a second | Its samples                   |
| -------------- | ----------------------------------- | ------ | ---------------- | ----------------------------- |
| `one`          | 1, named none                       | 9      | 8,000            | 24 bits of `v(c, n)`          |
| `two`          | `FL`, `FR`                          | 8      | 44,100           | 24 bits of `v(c, n)`          |
| `three`        | 3, named none                       | 5      | 48,000           | 24 bits of `v(c, n)`          |
| `six`          | `FL`, `FR`, `FC`, `LFE`, `BL`, `BR` | 7      | 48,000           | 24 bits of `v(c, n)`          |
| `five-side`    | `FL`, `FR`, `FC`, `SL`, `SR`        | 4      | 96,000           | 24 bits of `v(c, n)`          |
| `six-moved`    | `FC`, `LFE`, `BR`, `FL`, `BL`, `FR` | 3      | 48,000           | 24 bits of `v(c, n)`          |
| `pair`         | `BL`, `BR`                          | 5      | 44,100           | 24 bits of `v(c + 2, n + 6)`  |
| `unnamed-pair` | 2, named none                       | 3      | 44,100           | 24 bits of `v(c + 4, n + 12)` |
| `six-fine`     | `FL`, `FR`, `FC`, `LFE`, `BL`, `BR` | 40     | 48,000           | 53 bits of `v(c, n)`          |
| `pair-fine`    | 2, named none                       | 12     | 48,000           | 53 bits of `v(c + 1, n)`      |
| `long`         | 1, named none                       | 240    | 48,000           | 24 bits of `v(c, n)`          |
| `long-pair`    | `FL`, `FR`                          | 180    | 44,100           | 53 bits of `v(c + 1, n)`      |
| `long-low`     | 1, named none                       | 60     | 8,000            | 24 bits of `v(c + 3, n + 9)`  |

`long` and `long-pair` are longer than the filter of a change of rate reaches
to both sides, which is 64 samples each way where it is not stretched, so
some of their new samples are made of the sound alone. `long-low` is shorter
than one side of it: each of its new samples reaches past an end, where the
filter takes zeros.

## What is kept

`cases.json` holds the sounds and the cases, one to a line, as the script
wrote it. A case names its operation (`op`), the sound it is of (`source`) and
the operation's arguments (`args`), in frames; and what the result must be:
its `channels`, the `names` of its channels where it names them, its `frames`,
and its samples in `expected/<name>.f64`, kept as the sounds are. A change of
channels has `mean_squares` too: the mean of the squares of every sample
before it and after it. A case that leaves the sound at another rate than its
source's has that `rate`. A case of the operation `chain` has `steps`, each an
operation with its arguments, in their order.

| Operation | Cases | What they show                                                                                                                                                                                                                                                                                                                                                               |
| --------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `range`   | 5     | a range inside a sound, one with no end, an end past the last sample, the whole sound, and one frame of six channels                                                                                                                                                                                                                                                         |
| `pad`     | 4     | silence before, after and both, and none                                                                                                                                                                                                                                                                                                                                     |
| `fade`    | 36    | each curve, in and out, over 1 to 40 frames of one, two and six channels: a fade of one sample, of a whole sound, and of an odd and an even length                                                                                                                                                                                                                           |
| `gain`    | 8     | no gain, whole powers of ten up and down, and five gains that are none, one of them the gain, of those measured, whose number lies farthest from the nearest one to the power                                                                                                                                                                                                |
| `reverse` | 4     | one, two, three and six channels, an odd and an even number of frames                                                                                                                                                                                                                                                                                                        |
| `matrix`  | 13    | `mean` of two channels named three ways and of samples of 53 bits, `copy`, and the two matrices of BS.775 of a sound with and without low frequencies, with the side pair, with its channels in another order, and of samples of 53 bits                                                                                                                                     |
| `append`  | 4     | no gap and a gap, a second sound that names other channels, a first that names none, and a sound after its like                                                                                                                                                                                                                                                              |
| `rate`    | 9     | down and up by 160 to 147, up and down by 6, to half and to twice, down by one sample a second in 44,100, down by 240 to one sample, and the rate the sound has, which changes nothing                                                                                                                                                                                       |
| `pitch`   | 8     | an octave up and down, which are steps of exactly 2 and a half, two octaves up, a fifth up, three and a half semitones down, a hundredth of one up, thirty and a quarter down, and none, which changes nothing                                                                                                                                                               |
| `chain`   | 7     | five operations one way and the same five another way, which give two sounds of one length; a change of channels between a range, a fade and a joining; two channels of one and back; a range of a range with a sound joined to it; a range, a fade and silence counted in the samples a change of rate left; and a change of pitch, a reversal, a change of rate and a gain |
