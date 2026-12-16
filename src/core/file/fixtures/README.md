# File fixtures

Small files of each kind the tools admit, for the tests that tell what a file
is from its bytes (`../tell.test.ts`), that read what a picture's header says
(`../picture.test.ts` and the tests in `../picture/`), that read what the
header of a video or of a sound says (`../read.*.test.ts` and the tests in
`../container/`) and that count what decodes (`../read.decode.test.ts` and
the tests in `../decode/`). None comes from a third party: each was made on one machine
from a test pattern or a tone of the generating program's own, so the readers
are checked against bytes that a program other than this package's code
wrote. `mark.svg` was written by hand, and the PNGs that no encoder writes as
asked by a script.

`ffprobe/` holds what two builds of `ffprobe` printed for each file that
`ffprobe` reads, and `ffmpeg/` what the same builds of `ffmpeg` wrote when
they decoded it; [What ffprobe printed](#what-ffprobe-printed) and
[What ffmpeg wrote](#what-ffmpeg-wrote) say how. `expected/` holds what the
file read gives of each file under every build that was measured;
[What the read gives](#what-the-read-gives) says how.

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
| `fallback.png`           | an animation of one frame, after a still picture that is no frame of it                   |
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

Files whose headers differ, each a variation of one above:

| File                                                | What it is                                                                                                   |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `silent.mp4`                                        | the picture of `clip.mp4` with no sound                                                                      |
| `turned-90.mp4`, `turned-180.mp4`, `turned-270.mp4` | `silent.mp4` with a display matrix that turns the picture clockwise by so many degrees                       |
| `mirrored.mp4`                                      | the same with a matrix that mirrors the picture left to right                                                |
| `mirrored-turned-90.mp4`, `-180.mp4`, `-270.mp4`    | the same with a matrix that mirrors the picture and then turns it                                            |
| `tilted.mp4`                                        | the same with a matrix that turns the picture by 30 degrees, which is none of the eight orientations         |
| `wide-samples.mp4`                                  | the picture with samples of 4 by 3, so that its 64 stored columns are shown 85 wide                          |
| `ntsc.mp4`                                          | 15 frames at 30,000 over 1,001 frames a second                                                               |
| `interlaced.mp4`                                    | the picture coded as two fields, the top one first                                                           |
| `tagged.mp4`                                        | the picture at 10 bits, tagged as limited range with the matrix, the transfer and the primaries of BT.709    |
| `uneven.mp4`                                        | 11 frames of a source of 10 a second: seven a tenth of a second apart, then four that are three tenths apart |
| `uneven.mkv`                                        | the same frames in Matroska                                                                                  |
| `fragments.mp4`                                     | the streams of `clip.mp4` in fragments, after a `moov` that holds no frame                                   |
| `cut.mp4`                                           | the first 2,172 bytes of an MP4 of 2,715: 3 s of the picture, 30 frames by its header                        |
| `damaged.mp4`                                       | the whole of that MP4 with 60 bytes of its frames turned over: its header is as it was                       |
| `two-of-each.mp4`                                   | two videos and two sounds: the clip, its picture at 32×24 and 5 frames a second, and a second tone           |
| `late.mkv`                                          | the clip with FLAC in Matroska, every frame and every sample ten seconds later                               |
| `subtitled.mp4`                                     | the clip with a caption as `mov_text`, a timecode track, a title and a language a person chose               |
| `subtitled.mkv`                                     | the clip with Vorbis, the caption as SubRip, and the caption's file attached                                 |
| `cover.mp3`                                         | the tone of `tone.mp3` with a JPEG of 16×16 attached as its cover                                            |
| `sound.m4a`                                         | 0.5 s of AAC alone in the boxes of an MP4; brand `M4A `                                                      |
| `tone-24.wav`                                       | the tone of `tone.wav` at 24 bits, in the form of WAV that names its channels                                |
| `tone-24.flac`                                      | the same as FLAC                                                                                             |
| `tone-six.wav`                                      | 0.05 s of the tone on six channels                                                                           |
| `tone-piped.wav`                                    | `tone.wav` as written to a pipe: its header was written before its length was known                          |
| `tone-piped.mkv`                                    | the tone as FLAC in Matroska, written to a pipe: its segment gives no length, and its header no duration     |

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

| File                     | Options                                                                                                          |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `still.png`              | `-pix_fmt rgba`                                                                                                  |
| `still.jpg`              | none                                                                                                             |
| `still-444.jpg`          | `-pix_fmt yuvj444p`                                                                                              |
| `still.gif`              | none                                                                                                             |
| `animated.gif`           | none, from the source at `rate=5`                                                                                |
| `clear.gif`              | `-vf "split[a][b];[a]palettegen=reserve_transparent=1[p];[b][p]paletteuse=alpha_threshold=128"`, for 0.4 s       |
| `still.webp`             | `-c:v libwebp`                                                                                                   |
| `lossless.webp`          | `-c:v libwebp -lossless 1`                                                                                       |
| `alpha.webp`             | `-c:v libwebp -lossless 1`                                                                                       |
| `alpha-lossy.webp`       | `-c:v libwebp`                                                                                                   |
| `animated.webp`          | `-c:v libwebp -loop 0`, with `-map_metadata -1 -fflags +bitexact` for `<exact>`                                  |
| `animated-lossless.webp` | `-c:v libwebp -lossless 1 -loop 3`, for 0.6 s, with the same                                                     |
| `animated-alpha.webp`    | `-c:v libwebp -loop 1`, for 0.4 s, with the same                                                                 |
| `tone.wav`               | `-c:a pcm_s16le`                                                                                                 |
| `tone-rf64.wav`          | `-c:a pcm_s16le -rf64 always`                                                                                    |
| `tone.flac`              | `-c:a flac -metadata_header_padding 0`                                                                           |
| `tone.mp3`               | `-c:a libmp3lame -b:a 32k -ac 1 -metadata title="A title a person wrote" -id3v2_version 3`                       |
| `tone-bare.mp3`          | `-c:a libmp3lame -b:a 32k -ac 1 -id3v2_version 0 -write_xing 0`                                                  |
| `tone.aac`               | `-c:a aac -b:a 32k -f adts`                                                                                      |
| `tone.ogg`               | `-c:a libvorbis -q:a 0`                                                                                          |
| `clip.mp4`               | `<x264> -c:a aac -b:a 32k -movflags +faststart`, with the 44,100 Hz tone as a second input                       |
| `clip.mov`               | `<x264> -c:a pcm_s16le`, with the 8,000 Hz tone                                                                  |
| `clip.mkv`               | `<x264> -c:a flac`, with the 8,000 Hz tone                                                                       |
| `clip.webm`              | `-c:v libvpx-vp9 -crf 50 -b:v 0 -pix_fmt yuv420p -c:a libopus -b:a 16k`, with the 48,000 Hz tone                 |
| `still.avif`             | `-frames:v 1 -c:v libaom-av1 -still-picture 1 -cpu-used 8`                                                       |
| `silent.mp4`             | `<x264> -movflags +faststart`                                                                                    |
| `wide-samples.mp4`       | `-vf setsar=4/3 <x264>`                                                                                          |
| `ntsc.mp4`               | `<x264>`, from the source at `rate=30000/1001:duration=0.5`                                                      |
| `interlaced.mp4`         | `<x264>` with `-preset medium -flags +ildct+ilme -top 1`, and `-map_metadata -1 -fflags +bitexact` for `<exact>` |
| `tagged.mp4`             | `-vf setparams=range=tv:colorspace=bt709:color_trc=bt709:color_primaries=bt709 <x264>`, at `yuv420p10le`         |
| `uneven.mp4`, `.mkv`     | `-vf "select='lt(n,6)+not(mod(n,3))'" -fps_mode vfr <x264>`, from the source at `duration=2`                     |
| `fragments.mp4`          | as `clip.mp4`, with `-movflags frag_keyframe+empty_moov+default_base_moof` in place of its own                   |
| `sound.m4a`              | `-c:a aac -b:a 32k`                                                                                              |
| `tone-24.wav`            | `-c:a pcm_s24le`                                                                                                 |
| `tone-24.flac`           | `-sample_fmt s32 -bits_per_raw_sample 24 -c:a flac -metadata_header_padding 0`                                   |
| `tone-six.wav`           | `-ac 6 -c:a pcm_s16le`, from the 8,000 Hz tone at `duration=0.05`                                                |
| `tone-piped.wav`         | `-c:a pcm_s16le -f wav`, written to standard output                                                              |
| `tone-piped.mkv`         | `-c:a flac -f matroska`, written to standard output                                                              |

`<x264>` is
`-c:v libx264 -preset veryslow -crf 32 -pix_fmt yuv420p -bsf:v filter_units=remove_types=6`,
whose last part takes the encoder's own note of its settings out of the
stream.

The files that turn or mirror a picture copy `silent.mp4` with another display
matrix, so each holds the same frames, byte for byte:

```sh
ffmpeg <matrix> -i silent.mp4 -c copy <exact> <file>
```

| File                      | `<matrix>`                                     |
| ------------------------- | ---------------------------------------------- |
| `turned-90.mp4`           | `-display_rotation:v:0 -90`                    |
| `turned-180.mp4`          | `-display_rotation:v:0 180`                    |
| `turned-270.mp4`          | `-display_rotation:v:0 90`                     |
| `mirrored.mp4`            | `-display_hflip:v:0`                           |
| `mirrored-turned-90.mp4`  | `-display_hflip:v:0 -display_rotation:v:0 90`  |
| `mirrored-turned-180.mp4` | `-display_vflip:v:0`                           |
| `mirrored-turned-270.mp4` | `-display_hflip:v:0 -display_rotation:v:0 -90` |
| `tilted.mp4`              | `-display_rotation:v:0 30`                     |

The option counts a rotation counterclockwise, and a file is named for the
turn clockwise that shows its picture. Each name was held against the frame
FFmpeg 9.1 shows for the file: the stored frame, mirrored and turned as the
name says, is that frame.

`cut.mp4` is the first eight tenths of the bytes of a file made as
`silent.mp4` from three seconds of the source. `damaged.mp4` is that whole
file with each of 60 bytes replaced by its complement, from the middle of
what follows the word `mdat` on. `two-of-each.mp4` takes four sources: the
clip, `testsrc2=size=32x24:rate=5:duration=1`, the 44,100 Hz tone and
`sine=frequency=880:sample_rate=22050:duration=0.5`, with `-map` for each and
`<x264> -c:a aac -b:a 32k`. `late.mkv` is made as `clip.mkv`, with
`-output_ts_offset 10`. `cover.mp3`, `subtitled.mp4` and `subtitled.mkv`
take a second file each, a JPEG of 16×16 made as `still.jpg` and a caption of
one line, `words.srt`:

```sh
ffmpeg -f lavfi -i <tone> -i cover.jpg -map 0:a -map 1:v -c:a libmp3lame -b:a 32k -ac 1 \
  -c:v copy -disposition:v attached_pic -id3v2_version 3 <exact> cover.mp3
ffmpeg -f lavfi -i <clip> -f lavfi -i <tone> -i words.srt <x264> -c:a aac -b:a 32k -c:s mov_text \
  -timecode 01:00:00:00 -map_metadata -1 -metadata title="A title a person wrote" \
  -metadata:s:a:0 language=jpn -fflags +bitexact subtitled.mp4
ffmpeg -f lavfi -i <clip> -f lavfi -i <tone> -i words.srt -attach words.srt \
  -metadata:s:t mimetype=text/plain <x264> -c:a libvorbis -q:a 0 -c:s srt -fflags +bitexact subtitled.mkv
```

The caption and the title are words a person might write into a file, and no
result of a header read carries them.

The PNGs other than `still.png` were written by a script, chunk by chunk over
`zlib`, since an encoder chooses the color type and the chunks itself. Each is
one flat color: a header chunk of the depth and the color type its row names,
a `PLTE` and a `tRNS` chunk where it has them, and the rows with no filter,
compressed. `interlaced.png` holds its rows as the seven passes; `animated.png`
holds an `acTL` chunk for three frames and two plays, and for each frame an
`fcTL` chunk with a delay of 1 over 10, the first before the `IDAT` chunk and
the others before an `fdAT` chunk. `fallback.png` holds an `acTL` chunk for one
frame, the `IDAT` chunk with no `fcTL` chunk before it, and then one `fcTL`
and one `fdAT` chunk: its still picture is red and no frame of its animation,
whose one frame is green.

## What ffprobe printed

`ffprobe/<build>/<file>.json` is what a build of `ffprobe` printed on its
standard output for a file above, run as the package runs it:

```sh
ffprobe -hide_banner -loglevel error -threads 4 -protocol_whitelist file <more> \
  -f <demuxer> -i /dev/fd/3 -show_format -show_streams -of json 3< <file>
```

`<demuxer>` is the one the package tells for the file's kind, `apng` for
`animated.png` and `fallback.png`, and `<more>` is `-enable_drefs 0 -use_absolute_path 0` for
the demuxer `mov`. Every run ended with 0. Of the three animated WebPs each
build said a line on its error output, kept beside as `<file>.err`; of the
others it said nothing. The files are kept as they were printed, and no line
of them is written by hand.

| Build          | Where it came from                      |
| -------------- | --------------------------------------- |
| `ffmpeg-4.4.2` | Ubuntu 22.04 (`4.4.2-0ubuntu0.22.04.1`) |
| `ffmpeg-9.1`   | Alpine edge (`9.1`)                     |

They are the oldest and the newest of seven builds that were run on these
files: 4.4.2, 5.1.9, 6.1.1, 7.1.6, 8.0.1, 8.1.2 and 9.1. Every value the
reader takes from what a build between them printed is one that the oldest or
the newest gives. The two differ in these:

- the field order of H.264 in an MP4 or a QuickTime file, which 4.4.2 does
  not print;
- the duration of an MP3 with a frame that says how long the sound is
  (`tone.mp3`, `cover.mp3`): 0.548571 s up to 7.1.6, and 0.5 s from 8.0.1 on;
- the duration of the container of `ntsc.mp4` and of `uneven.mp4`, which
  changes between 5.1.9 and 6.1.1, and with it the bit rate the package works
  out from it;
- the bit rate of the sound of `fragments.mp4`, 24,445 or 24,446;
- the codec of the file attached to `subtitled.mkv`, which only 4.4.2 names.

## What ffmpeg wrote

`ffmpeg/<build>/<file>.framecrc` is what a build of `ffmpeg` wrote on its
standard output when it decoded a file above, run as the package runs it, and
`<file>.err` what it said on its error output, where it said anything:

```sh
ffmpeg -nostdin -hide_banner -loglevel error -filter_threads 4 -filter_complex_threads 4 \
  -copyts -noautorotate -threads 4 -protocol_whitelist file <more> -f <demuxer> -i /dev/fd/3 \
  <maps> <sync> passthrough <bases> -threads 4 -c:v rawvideo -c:a pcm_s16le -f framecrc - 3< <file>
```

`<maps>` is `-map 0:<index>` for each video and each sound stream the same
build's `ffprobe` listed, `<bases>` is `-enc_time_base:<n> <num>:<den>` for
each video among them, with the time base `ffprobe` printed for it, and
`<sync>` is `-vsync` under 4.4.2 and `-fps_mode` under 9.1. The builds are
the two above. Every run ended with 0 but those of the three animated WebPs,
which no build decodes: they ended with 1 under 4.4.2 and with 69 under 9.1,
and wrote no line. The files are kept as they were written.

The same seven builds were run, and of 56 of the 63 files every build gives
a decode the same. They count the same frames of every video, at the same
times, and the same samples of every sound that is PCM, FLAC, MP3, Opus or
AAC in ADTS. They differ in these:

- the samples of an AAC stream in an MP4 (`clip.mp4`, `sound.m4a`,
  `subtitled.mp4`, `two-of-each.mp4`): 22,528 of the tone at 44,100 Hz up to
  8.1.2, and 22,050 under 9.1;
- the Vorbis stream of `tone.ogg`: 22,080 samples from 128 on under 4.4.2,
  21,922 from 128 on from 5.1.9 to 8.1.2, and 21,922 from 0 on under 9.1;
- when the last sample of `clip.webm` and of `subtitled.mkv` comes under
  5.1.9: 24 and 3 samples later than under every other build, since the
  times of its lines do not add up as their samples do.

A decoder gives a sound in pieces of its own choosing, so the lines of a
sound differ between builds where its samples do not: `tone.wav` is one line
up to 6.1.1 and four from 7.1.6 on.

Without `-copyts`, `ffmpeg` takes the time a file starts at off every
timestamp: every build then gives `late.mkv` its first frame at 0, and the
builds up to 8.0.1 give the streams of `clip.webm` a start of 7 thousandths
of a second, which is how far before 0 they take its sound to start.

What a build said of a file differs more: of `cut.mp4`, 4.4.2 and 5.1.9 say
`partial file` and the later builds nothing.

## What the read gives

`expected/<file>.json` is the expectation of one file above: under `probe`
and under `decode`, what `media_file_read` gives of it with that method, and
under `apart` the places of a result at which the measured builds give
another value, or some give none. A place is the keys from the root of a
result on, joined by dots, with a number from 0 for a place in a list
(`decoded.1.samples` is of the second entry of `decoded`). An expectation
holds nothing at such a place. So it holds all that the package reads itself,
and of what a program reads the values that the seven builds give alike. A
list is held as a whole or not at all: where the builds give lists of
another length, or an entry of which nothing is alike, the list is apart.

A result is held without its `path` and its `note`, which say where the file
is and what a result is, and with its `programs` by name alone, since every
build has a version of its own. A call that is refused is held as its error.

Two checks read these files:

- `../read.fixtures.test.ts` puts what the oldest and the newest build
  printed for each file through the tool. Fakes of the two programs print it,
  and no real program runs. What both give alike is the expectation, and
  where they differ is what `apart` names.
- `scripts/check-programs.mjs` runs the tool on a copy of each file with the
  programs a person installed, on macOS and on Linux, and holds what that
  build gives to the same expectation, and the path to the copy's own.

Three places are apart though the oldest and the newest build agree on them,
since a build between them gives another value. `BETWEEN` in
`../expected.testing.ts` names them: 5.1.9 takes the last sample of the Opus
stream of `clip.webm` and of the Vorbis stream of `subtitled.mkv` to come
later, and 8.0.1 says a line of that Opus stream on its error output. No
recording here shows either, so the test takes them as they were measured.

No line of these files is written by hand. After a file, a recording or what
a result holds has changed, write them again and lay them out:

```sh
bun -e 'import { writeExpectations } from "./src/core/file/expected.testing"; await writeExpectations()'
pnpm exec prettier --write src/core/file/fixtures/expected
```
