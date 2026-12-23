# Sample fixtures

Small WAVs of every way a PCM WAV holds its samples, for the tests of the
reader that gives a sound's samples (`../wav.test.ts` and the tests beside
it). None comes from a third party, and none was written by this package's
code: a script wrote each byte by byte, since an encoder chooses the layout
of a file itself.

`expected/<file>.f64` holds the samples a reader must give of `<file>`: each
as a 64-bit float with its smallest byte first, the channels of a frame one
after another, where full scale is 1. The script wrote them from the pattern
below by the rule of each format, never by reading the file back.

| Program | Version                                          |
| ------- | ------------------------------------------------ |
| Python  | 3.14, for the files                              |
| FFmpeg  | 4.4.2, 5.1.9, 6.1.1, 7.1.6, 8.0.1, 8.1.2 and 9.1 |

## The pattern

Every file holds one pattern. The sample of channel `c` at frame `n` is taken
from a number of 32 bits,

```text
v(c, n) = (n * A[c] + B[c] + n * n * C[c]) mod 4294967296
```

with the constants below.

| Channel | `A`        | `B`        | `C`   |
| ------- | ---------- | ---------- | ----- |
| 0       | 2654435761 | 305419896  | 97    |
| 1       | 2654445111 | 2596069104 | 193   |
| 2       | 2246822519 | 19088743   | 389   |
| 3       | 3266489917 | 4275878552 | 769   |
| 4       | 668265263  | 1164413355 | 1543  |
| 5       | 374761393  | 3735928559 | 3079  |
| 6       | 1597334677 | 3405691582 | 6151  |
| 7       | 2869860233 | 4027431614 | 12289 |

- A whole number of `b` bits is the upper `b` bits of `v`, less half its
  range: from −32,768 to 32,767 for 16 bits. A file of 24 or of 32 bits
  therefore holds samples whose lower bytes are not 0.
- A sample of 8 bits is stored unsigned, with 128 added.
- A sample of fewer bits than its container stands in the container's upper
  bits, and the bits under it are 0.
- A floating-point sample is the whole number of 24 bits times 3, over
  16,777,216: from −1.5 to 1.5, so that 21 of the 64 samples of a file are
  at or past full scale. A file of 32 bits holds it as that format rounds
  it.

## The files

Every file holds 32 frames of two channels unless its row says otherwise.

| File                               | What it is                                                                                                     |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `u8.wav`                           | whole numbers of 8 bits, one channel, 33 frames, at 8,000 samples a second                                     |
| `s16.wav`                          | whole numbers of 16 bits, at 44,100                                                                            |
| `s24.wav`, `s32.wav`               | whole numbers of 24 and of 32 bits, at 48,000                                                                  |
| `s24-named.wav`                    | `s24.wav` in the form that names its channels: left and right                                                  |
| `s20-in-24.wav`                    | whole numbers of 20 bits in three bytes, in the form that says so and names left and right, at 96,000          |
| `f32.wav`, `f64.wav`               | floating point of 32 and of 64 bits, at 48,000; `f32.wav` has a `fact` chunk before its samples                |
| `f32-named.wav`                    | `f32.wav` in the form that names its channels: left and right                                                  |
| `six.wav`                          | six channels of 16 bits, 16 frames, at 48,000, named as left, right, centre, low frequencies and the back pair |
| `eight.wav`                        | eight channels of 16 bits, 8 frames, at 192,000, in the plain form, which names none                           |
| `rf64.wav`                         | `s16.wav` as a file whose lengths take 64 bits: both lengths of 32 are all ones, and a chunk has them          |
| `no-length.wav`, `zero-length.wav` | `s16.wav` as a writer leaves it that did not know its length: both lengths all ones, and both 0                |
| `chunks.wav`                       | `u8.wav` with a chunk of odd length before its format, one before its samples and one after them               |
| `alaw.wav`                         | 33 samples coded as A-law, which is no PCM: a reader of PCM does not read it, and no samples are kept          |

The samples of `u8.wav` and of `chunks.wav` take an odd number of bytes, so
a byte of padding follows them, which is no sample.

## What the samples were held against

The script's samples were compared with what `ffmpeg` gives of each file when
it is asked for 64-bit floats, before they were kept:

```sh
ffmpeg -nostdin -hide_banner -loglevel error -f wav -i <file> \
  -map 0:0 -map_metadata -1 -threads 4 -c:a pcm_f64be -f au -
```

Each of the seven builds, on arm64, writes a header of 32 bytes that gives the
file's rate and channels, and after it, of each of the 15 files of PCM, the
samples kept for it, with the largest byte of each first; and says nothing.
Each decodes `alaw.wav` to 33 samples of one channel at 8,000.
