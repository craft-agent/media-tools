# File fixtures

Small files of each kind the tools admit, for the tests that tell what a file
is from its bytes (`../tell.test.ts`). None comes from a third party: each was
made on one machine from a test pattern or a tone of the generating program's
own, so the rules are checked against bytes that a program other than this
package's code wrote. `mark.svg` was written by hand.

| Program | Version                                             |
| ------- | --------------------------------------------------- |
| FFmpeg  | 7.1.6, as Debian 13 packages it (`7.1.6-0+deb13u1`) |

## The files

| File            | What it is                                                                                |
| --------------- | ----------------------------------------------------------------------------------------- |
| `still.png`     | 20×12, 8-bit RGBA                                                                         |
| `still.jpg`     | 20×12, baseline                                                                           |
| `still.gif`     | 20×12, one frame, `GIF89a`                                                                |
| `still.webp`    | 20×12, lossy: a `VP8 ` chunk                                                              |
| `icons.ico`     | two images: 16×16 stored as a PNG, and 32×32 stored as a bitmap                           |
| `mark.svg`      | 20 mm by 12 mm with a `viewBox`, after an XML declaration and a comment                   |
| `tone.wav`      | 0.25 s of a 440 Hz sine at 8,000 samples a second, 16 bits, one channel                   |
| `tone-rf64.wav` | the same in the RF64 form, whose lengths take 64 bits                                     |
| `tone.flac`     | the same as FLAC, with no padding block                                                   |
| `tone.mp3`      | 0.5 s at 44,100 samples a second, after an ID3v2.3 tag that holds a title                 |
| `tone-bare.mp3` | the same with no tag and no frame of its own for the header: it starts with a sound frame |
| `tone.aac`      | 0.5 s as AAC in ADTS                                                                      |
| `tone.ogg`      | 0.5 s as Vorbis in Ogg                                                                    |
| `clip.mp4`      | 1 s of 64×48 H.264 at 10 frames a second with AAC; brand `isom`, `moov` before the data   |
| `clip.mov`      | the same picture with 16-bit PCM in QuickTime; brand `qt  `, `moov` after the data        |
| `clip.mkv`      | the same picture with FLAC in Matroska                                                    |
| `clip.webm`     | 1 s of 64×48 VP9 with Opus in WebM                                                        |
| `still.avif`    | a still picture in the boxes of an MP4, with no `moov`: no kind of the list               |

## How they were made

Every file but the SVG and the ICO came from one command of this form, where
`<exact>` keeps the build's name and the day out of the file
(`-map_metadata -1 -fflags +bitexact -flags:v +bitexact -flags:a +bitexact`):

```sh
ffmpeg -f lavfi -i <source> <options> <exact> <file>
```

The ICO came from two PNG stills made that way, of 16×16 and of 32×32:

```sh
ffmpeg -i 16.png -i 32.png -map 0 -map 1 -c:v:0 copy -c:v:1 bmp <exact> icons.ico
```

The sources are `testsrc2=size=20x12:rate=1:duration=1` for a still (with
`-frames:v 1`), `testsrc2=size=64x48:rate=10:duration=1` for a clip, and
`sine=frequency=440` with `sample_rate=8000:duration=0.25` for the PCM and
FLAC tones, `sample_rate=44100:duration=0.5` for the others and
`sample_rate=48000:duration=0.5` for Opus.

| File            | Options                                                                                          |
| --------------- | ------------------------------------------------------------------------------------------------ |
| `still.png`     | `-pix_fmt rgba`                                                                                  |
| `still.jpg`     | none                                                                                             |
| `still.gif`     | none                                                                                             |
| `still.webp`    | `-c:v libwebp`                                                                                   |
| `tone.wav`      | `-c:a pcm_s16le`                                                                                 |
| `tone-rf64.wav` | `-c:a pcm_s16le -rf64 always`                                                                    |
| `tone.flac`     | `-c:a flac -metadata_header_padding 0`                                                           |
| `tone.mp3`      | `-c:a libmp3lame -b:a 32k -ac 1 -metadata title="A title a person wrote" -id3v2_version 3`       |
| `tone-bare.mp3` | `-c:a libmp3lame -b:a 32k -ac 1 -id3v2_version 0 -write_xing 0`                                  |
| `tone.aac`      | `-c:a aac -b:a 32k -f adts`                                                                      |
| `tone.ogg`      | `-c:a libvorbis -q:a 0`                                                                          |
| `clip.mp4`      | `<x264> -c:a aac -b:a 32k -movflags +faststart`, with the 44,100 Hz tone as a second input       |
| `clip.mov`      | `<x264> -c:a pcm_s16le`, with the 8,000 Hz tone                                                  |
| `clip.mkv`      | `<x264> -c:a flac`, with the 8,000 Hz tone                                                       |
| `clip.webm`     | `-c:v libvpx-vp9 -crf 50 -b:v 0 -pix_fmt yuv420p -c:a libopus -b:a 16k`, with the 48,000 Hz tone |
| `still.avif`    | `-frames:v 1 -c:v libaom-av1 -still-picture 1 -cpu-used 8`                                       |

`<x264>` is
`-c:v libx264 -preset veryslow -crf 32 -pix_fmt yuv420p -bsf:v filter_units=remove_types=6`,
whose last part takes the encoder's own note of its settings out of the
stream.
