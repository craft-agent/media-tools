# File fixtures

Small files of each kind the tools admit, for the tests that tell what a file
is from its bytes (`../tell.test.ts`) and that read what a picture's header
says (`../picture.test.ts` and the tests in `../picture/`). None comes from a
third party: each was made on one machine from a test pattern or a tone of the
generating program's own, so the readers are checked against bytes that a
program other than this package's code wrote. `mark.svg` was written by hand,
and the PNGs that no encoder writes as asked by a script.

| Program | Version                                             |
| ------- | --------------------------------------------------- |
| FFmpeg  | 7.1.6, as Debian 13 packages it (`7.1.6-0+deb13u1`) |
| Python  | 3.13, for the PNGs written chunk by chunk           |

## The files

Every picture is 20 by 12 pixels unless its row says otherwise.

| File                     | What it is                                                                                |
| ------------------------ | ----------------------------------------------------------------------------------------- |
| `still.png`              | 8-bit RGBA                                                                                |
| `rgb.png`                | 8-bit RGB                                                                                 |
| `rgb-trns.png`           | 8-bit RGB with a `tRNS` chunk: one color stands for none                                  |
| `palette.png`            | a palette of two colors                                                                   |
| `palette-trns.png`       | the same palette with a `tRNS` chunk: its first color is transparent                      |
| `gray16.png`             | 16-bit gray                                                                               |
| `graya16.png`            | 16-bit gray with alpha                                                                    |
| `interlaced.png`         | 8-bit RGBA in seven passes                                                                |
| `animated.png`           | three frames of a tenth of a second each, played twice; the still picture is the first    |
| `still.jpg`              | baseline, color at half the resolution both ways                                          |
| `still-444.jpg`          | baseline, every component with the same sampling factors                                  |
| `still.gif`              | one frame, `GIF89a`                                                                       |
| `animated.gif`           | five frames of a fifth of a second each, looping without end                              |
| `clear.gif`              | two frames with a transparent color                                                       |
| `still.webp`             | lossy: a `VP8 ` chunk                                                                     |
| `lossless.webp`          | lossless: a `VP8L` chunk                                                                  |
| `alpha.webp`             | lossless with alpha                                                                       |
| `alpha-lossy.webp`       | lossy with alpha: an extended header, an `ALPH` chunk and a `VP8 ` chunk                  |
| `animated.webp`          | five lossy frames of a fifth of a second each, looping without end                        |
| `animated-lossless.webp` | three lossless frames, looping three times                                                |
| `animated-alpha.webp`    | two lossy frames with alpha, looping once                                                 |
| `icons.ico`              | two images: 16×16 stored as a PNG, and 32×32 stored as a bitmap                           |
| `mark.svg`               | 20 mm by 12 mm with a `viewBox`, after an XML declaration and a comment                   |
| `tone.wav`               | 0.25 s of a 440 Hz sine at 8,000 samples a second, 16 bits, one channel                   |
| `tone-rf64.wav`          | the same in the RF64 form, whose lengths take 64 bits                                     |
| `tone.flac`              | the same as FLAC, with no padding block                                                   |
| `tone.mp3`               | 0.5 s at 44,100 samples a second, after an ID3v2.3 tag that holds a title                 |
| `tone-bare.mp3`          | the same with no tag and no frame of its own for the header: it starts with a sound frame |
| `tone.aac`               | 0.5 s as AAC in ADTS                                                                      |
| `tone.ogg`               | 0.5 s as Vorbis in Ogg                                                                    |
| `clip.mp4`               | 1 s of 64×48 H.264 at 10 frames a second with AAC; brand `isom`, `moov` before the data   |
| `clip.mov`               | the same picture with 16-bit PCM in QuickTime; brand `qt  `, `moov` after the data        |
| `clip.mkv`               | the same picture with FLAC in Matroska                                                    |
| `clip.webm`              | 1 s of 64×48 VP9 with Opus in WebM                                                        |
| `still.avif`             | a still picture in the boxes of an MP4, with no `moov`: no kind of the list               |

## How they were made

Every file but the SVG, the ICO and the PNGs of the script came from one
command of this form, where `<exact>` keeps the build's name and the day out of
the file
(`-map_metadata -1 -fflags +bitexact -flags:v +bitexact -flags:a +bitexact`):

```sh
ffmpeg -f lavfi -i <source> <options> <exact> <file>
```

The ICO came from two PNG stills made that way, of 16×16 and of 32×32:

```sh
ffmpeg -i 16.png -i 32.png -map 0 -map 1 -c:v:0 copy -c:v:1 bmp <exact> icons.ico
```

The sources are `testsrc2=size=20x12:rate=1:duration=1` for a still (with
`-frames:v 1`), the same at `rate=5` for an animation,
`testsrc2=size=64x48:rate=10:duration=1` for a clip, and `sine=frequency=440`
with `sample_rate=8000:duration=0.25` for the PCM and FLAC tones,
`sample_rate=44100:duration=0.5` for the others and
`sample_rate=48000:duration=0.5` for Opus. A picture with alpha has
`color=c=red@0.5:size=20x12,format=rgba` as its source, and `clear.gif`
`color=c=red@0.0`.

| File                     | Options                                                                                                    |
| ------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `still.png`              | `-pix_fmt rgba`                                                                                            |
| `still.jpg`              | none                                                                                                       |
| `still-444.jpg`          | `-pix_fmt yuvj444p`                                                                                        |
| `still.gif`              | none                                                                                                       |
| `animated.gif`           | none, from the source at `rate=5`                                                                          |
| `clear.gif`              | `-vf "split[a][b];[a]palettegen=reserve_transparent=1[p];[b][p]paletteuse=alpha_threshold=128"`, for 0.4 s |
| `still.webp`             | `-c:v libwebp`                                                                                             |
| `lossless.webp`          | `-c:v libwebp -lossless 1`                                                                                 |
| `alpha.webp`             | `-c:v libwebp -lossless 1`                                                                                 |
| `alpha-lossy.webp`       | `-c:v libwebp`                                                                                             |
| `animated.webp`          | `-c:v libwebp -loop 0`, with `-map_metadata -1 -fflags +bitexact` for `<exact>`                            |
| `animated-lossless.webp` | `-c:v libwebp -lossless 1 -loop 3`, for 0.6 s, with the same                                               |
| `animated-alpha.webp`    | `-c:v libwebp -loop 1`, for 0.4 s, with the same                                                           |
| `tone.wav`               | `-c:a pcm_s16le`                                                                                           |
| `tone-rf64.wav`          | `-c:a pcm_s16le -rf64 always`                                                                              |
| `tone.flac`              | `-c:a flac -metadata_header_padding 0`                                                                     |
| `tone.mp3`               | `-c:a libmp3lame -b:a 32k -ac 1 -metadata title="A title a person wrote" -id3v2_version 3`                 |
| `tone-bare.mp3`          | `-c:a libmp3lame -b:a 32k -ac 1 -id3v2_version 0 -write_xing 0`                                            |
| `tone.aac`               | `-c:a aac -b:a 32k -f adts`                                                                                |
| `tone.ogg`               | `-c:a libvorbis -q:a 0`                                                                                    |
| `clip.mp4`               | `<x264> -c:a aac -b:a 32k -movflags +faststart`, with the 44,100 Hz tone as a second input                 |
| `clip.mov`               | `<x264> -c:a pcm_s16le`, with the 8,000 Hz tone                                                            |
| `clip.mkv`               | `<x264> -c:a flac`, with the 8,000 Hz tone                                                                 |
| `clip.webm`              | `-c:v libvpx-vp9 -crf 50 -b:v 0 -pix_fmt yuv420p -c:a libopus -b:a 16k`, with the 48,000 Hz tone           |
| `still.avif`             | `-frames:v 1 -c:v libaom-av1 -still-picture 1 -cpu-used 8`                                                 |

`<x264>` is
`-c:v libx264 -preset veryslow -crf 32 -pix_fmt yuv420p -bsf:v filter_units=remove_types=6`,
whose last part takes the encoder's own note of its settings out of the
stream.

The PNGs other than `still.png` were written by a script, chunk by chunk over
`zlib`, since an encoder chooses the color type and the chunks itself. Each is
one flat color: a header chunk of the depth and the color type its row names,
a `PLTE` and a `tRNS` chunk where it has them, and the rows with no filter,
compressed. `interlaced.png` holds its rows as the seven passes; `animated.png`
holds an `acTL` chunk for three frames and two plays, and for each frame an
`fcTL` chunk with a delay of 1 over 10, the first before the `IDAT` chunk and
the others before an `fdAT` chunk.
