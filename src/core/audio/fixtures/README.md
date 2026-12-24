# Audio fixtures

Small sounds for the tests of the audio read (`../read.fixtures.test.ts` and
the tests beside it). None comes from a third party, and none was written by
this package's code: a script wrote each sample by sample, so what a file
holds is known without measuring it.

`expected/<name>.json` holds a call and the result it must give: its
`arguments`, and the `result` without its `path` and its `note`. The script
worked each result out from the samples it wrote, by the documents the read
names, and shares no code with the package:

- a peak, a first and a last sample are the samples themselves, and a level
  is taken with a logarithm of 60 decimal digits: rounded up for a peak, and
  to the nearest with a half away from zero for anything else;
- a mean square and a mean are fractions of whole numbers, exact until they
  are rounded;
- a true peak takes the 48 coefficients of ITU-R BS.1770-5, Annex 2, in
  whole numbers, with what lies outside the sound as 0, and the larger of
  what they give and the sample peak;
- the loudness and its range take the two filters of the K-weighting in
  their plain direct form, with the platform's own logarithm and tangent,
  blocks and windows at the samples the conventions give, and the gates as
  ITU-R BS.1770-5 and the reference code of EBU Tech 3342 write them. No
  value of them lies within a millionth of a decibel of where two readings
  would round it apart;
- a threshold is compared in whole hundredths.

| Program | Version                                              |
| ------- | ---------------------------------------------------- |
| Python  | 3.14, for the files and for what is kept beside them |

The tests give each kept call through the tool. The check with the real
programs (`scripts/check-programs.mjs`) gives each through the built command
line too, on macOS and on Linux, under Node.js and under Bun, and holds the
samples the package reads of each of these files to those `ffmpeg` decodes of
it.

## The files

Every file is a WAV of whole numbers of 16 bits at 8,000 samples a second
unless its row says otherwise. A tone's sample `n` is its peak times
`sin(2π × Hz × n / rate)`, brought to the nearest whole number of 16 bits, a
half going up; a level in dBFS is of that peak.

| File           | What it holds                                                                                                                                                                                                                                                                          |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tone.wav`     | one channel at 48,000 samples a second, half a second: 1,000 Hz at half of full scale, so its largest sample is 16,384 of 32,768                                                                                                                                                       |
| `levels.wav`   | one channel, seven seconds: 440 Hz at −20 dBFS for four seconds and at −32 dBFS for three, the phase carried on, on a constant of 0.01                                                                                                                                                 |
| `clipped.wav`  | two channels, 400 frames: 100 Hz at 0.8 of full scale on the left and 0.6 on the right, and at 1.25 in three half-cycles, held there to what 16 bits hold: frames 92 to 108 of the left at 32,767, frames 212 to 228 of the right at −32,768, frames 292 to 308 of the left at −32,768 |
| `silence.wav`  | one channel: 4,000 samples of 0, then 440 Hz at −12 dBFS for 3,600 samples, at −60 dBFS for 800 and at −12 dBFS for 3,600, then 8,000 samples of 0. The two loud parts start and end away from a crossing of 0                                                                         |
| `click.wav`    | one channel, 1,600 samples: 1,000 Hz at 0.8 of full scale that dies away as `e^(−n / 200)`                                                                                                                                                                                             |
| `surround.wav` | six channels in the form that names them (left, right, centre, low frequencies, the back pair), half a second: 440 Hz at −20, −20 and −23 dBFS, 60 Hz at −6 dBFS in the fourth, and 440 Hz at −26 dBFS in the last two                                                                 |
| `over.wav`     | one channel of 32-bit floating point, half a second: 440 Hz at 1.25 of full scale, each sample as 32 bits hold it, with the `fact` chunk such a file has                                                                                                                               |

## The calls

Each file has the plain call under its own name, and some have more:

| Kept                | The call gives                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------ |
| `tone.thresholds`   | a target for the loudness with a tolerance, and a ceiling for each peak: two met, one not  |
| `tone.window`       | a window of 0.4 seconds from 0.05: one block                                               |
| `tone.past-the-end` | a window whose end lies past the last sample, and which is too short for a block           |
| `levels.thresholds` | a target the loudness is not within the tolerance of, and a ceiling the true peak is under |
| `clipped.one-run`   | a `limit` of 1: one run is listed, three are counted, and two are under `cut`              |
| `silence.digital`   | a least length for the silence inside, and no level: no stretch of zeros is that long      |
| `silence.under`     | the same with a level of −50 dBFS: the 800 samples at −60 dBFS are one stretch             |
| `click.thresholds`  | a target for a loudness the click is too short to have, and a ceiling its peak is under    |
| `over.thresholds`   | a ceiling the true peak is over, and one the sample peak is under                          |
