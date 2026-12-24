# Pixel fixtures

Small PNGs of every color type and depth the format has, for the tests of the
reader that gives a PNG's pixels (`../png.test.ts` and the tests in
`../png/`). None comes from a third party, and none was written by this
package's code: each was written by a script, chunk by chunk over `zlib`,
since an encoder chooses the color type, the depth and the filters itself.

`expected/<file>.rgba` holds the pixels a reader must give of `<file>`: 8-bit
RGBA in rows from the top, four bytes a pixel, alpha not multiplied in. The
script wrote them from the pattern below by the rules of the PNG
specification, never by reading the file back.

| Program | Version                               |
| ------- | ------------------------------------- |
| Python  | 3.14, with zlib 1.2.12, for the files |
| libpng  | 1.6.58, through ImageMagick 7.1.2     |
| FFmpeg  | 8.1.2                                 |
| Pillow  | 12.3.0                                |

## The pattern

Every file holds one pattern. The sample of channel `c` at the pixel `(x, y)`
is taken from a number of 16 bits,

```text
v(c, x, y) = (x * A[c] + y * B[c] + x * y * C[c] + D[c]) mod 65536
```

with the constants below, by its upper bits: all 16 for a sample of 16 bits,
the upper 8 for one of 8, and so on down to the upper one. A file of 16 bits
therefore holds samples whose lower byte is not 0, which a reader must not
round by.

| Channel   | `A`   | `B`  | `C`  | `D`   |
| --------- | ----- | ---- | ---- | ----- |
| 0 (red)   | 7411  | 4801 | 311  | 1021  |
| 1 (green) | 2903  | 9281 | 547  | 40503 |
| 2 (blue)  | 5519  | 1213 | 97   | 22271 |
| 3 (alpha) | 13007 | 7919 | 1009 | 65213 |

- A gray file takes channel 0, a gray file with alpha channels 0 and 3, an RGB
  file channels 0 to 2 and an RGBA file all four.
- A file with a palette of `n` colors stores `v(0, x, y) mod n` at each pixel,
  and color `i` of its palette is the upper bytes of `v(0, i, 3)`,
  `v(1, i, 5)` and `v(2, i, 7)`.
- A row's filter is its number in its pass, from 0, mod 5: none, sub, up,
  average, Paeth. A file of five rows or more holds all five.
- The picture data is one `zlib` stream at level 9, in one `IDAT` chunk unless
  the file's row says otherwise.

## The files

Every picture is 9 by 7 pixels unless its name ends in another size.

| File                                                   | What it is                                                                                            |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `gray1.png`, `gray2.png`, `gray4.png`, `gray8.png`     | gray, of 1, 2, 4 and 8 bits                                                                           |
| `gray16.png`                                           | gray, of 16 bits                                                                                      |
| `graya8.png`, `graya16.png`                            | gray with alpha, of 8 and 16 bits                                                                     |
| `rgb8.png`, `rgb16.png`                                | RGB, of 8 and 16 bits                                                                                 |
| `rgba8.png`, `rgba16.png`                              | RGBA, of 8 and 16 bits                                                                                |
| `pal1.png`, `pal2.png`, `pal4.png`, `pal8.png`         | a palette of 2, 4, 16 and 200 colors, its indexes of 1, 2, 4 and 8 bits                               |
| `pal4-trns.png`                                        | the palette of 16 colors with a `tRNS` chunk: alpha 0, 64, 128, 200 and 254 for its first five colors |
| `gray2-trns.png`, `gray4-trns.png`, `gray8-trns.png`   | gray with a `tRNS` chunk that names the color of the pixel at (4, 3)                                  |
| `gray16-trns.png`                                      | the same at 16 bits: a pixel whose upper byte alone is that color's stays opaque                      |
| `rgb8-trns.png`, `rgb16-trns.png`                      | RGB with a `tRNS` chunk that names the color of the pixel at (4, 3)                                   |
| `rgba8-interlaced.png`, `rgb16-interlaced.png`         | stored in seven passes                                                                                |
| `gray1-interlaced.png`, `pal2-interlaced.png`          | the same, where a row of a pass ends inside a byte                                                    |
| `rgba8-interlaced-1x1.png`                             | one pixel in seven passes, six of which hold nothing                                                  |
| `rgba8-interlaced-2x3.png`, `rgba8-interlaced-5x1.png` | sizes at which some passes hold nothing                                                               |
| `gray1-interlaced-3x9.png`                             | nine rows of three pixels of 1 bit, in seven passes                                                   |
| `rgba8-split.png`                                      | the picture data in four `IDAT` chunks, the second of them empty                                      |
| `rgba8-extras.png`                                     | a `gAMA` and a `tEXt` chunk before the picture data and a `tEXt` chunk after it: none changes a pixel |
| `rgb8-33x17.png`, `gray2-33x17.png`                    | 33 by 17 pixels, so that every filter meets rows that differ                                          |

## What the pixels were held against

The script's pixels were compared with what three decoders give of each file,
before they were kept:

- **libpng** gives the same pixels of all 34 files. It was asked for 16 bits a
  sample, of which the upper byte is the pixel: asked for 8, it rounds a
  sample of 16 bits, which differs by 1 in some pixels.
- **FFmpeg** gives the same of all but `gray2-trns.png` and `gray4-trns.png`,
  in which it leaves every pixel opaque: it ignores the `tRNS` chunk of a gray
  PNG of fewer than 8 bits. It was asked for 16 bits a sample too, since it
  rounds as libpng does when asked for 8.
- **Pillow** gives the same of all but those two files and `rgb16-trns.png`,
  whose transparent color it ignores as well, and but for `gray16.png` and
  `gray16-trns.png`, which it does not bring to 8 bits by any rule of the
  format.

## Frames a decoder gives

`frames/` holds small JPEGs, WebPs and GIFs, for the tests of the reader that
makes pixels of the first frame a decoder gives (`../frame.test.ts` and the
tests in `../frame/`). None comes from a third party: a script wrote each from
the pattern above through Pillow's encoders, by the upper byte of each
sample. Every picture is 21 by 13 pixels: both sides are odd, so a plane of
color stored at half the resolution ends on a sample that covers one pixel.

| Program | Version                                              |
| ------- | ---------------------------------------------------- |
| Pillow  | 12.3.0, with libjpeg-turbo 3.1.4.1 and libwebp 1.6.0 |
| Python  | 3.14                                                 |

| File                       | What it is                                                               | Layout     |
| -------------------------- | ------------------------------------------------------------------------ | ---------- |
| `jpeg-420.jpg`             | color at half the resolution both ways                                   | `yuvj420p` |
| `jpeg-422.jpg`             | color at half the resolution across                                      | `yuvj422p` |
| `jpeg-444.jpg`             | color at the picture's own resolution                                    | `yuvj444p` |
| `jpeg-gray.jpg`            | gray                                                                     | `gray`     |
| `jpeg-cmyk.jpg`            | four inks                                                                | `gbrap`    |
| `jpeg-turned.jpg`          | `jpeg-420.jpg` with an orientation in its Exif data that asks for a turn | `yuvj420p` |
| `webp-lossy.webp`          | lossy                                                                    | `yuv420p`  |
| `webp-lossy-alpha.webp`    | lossy with alpha                                                         | `yuva420p` |
| `webp-lossless.webp`       | lossless                                                                 | `argb`     |
| `webp-lossless-alpha.webp` | lossless with alpha                                                      | `argb`     |
| `gif.gif`                  | one frame of a palette of 16 colors                                      | `bgra`     |
| `gif-clear.gif`            | the same, with one color of the palette standing for none                | `bgra`     |
| `gif-part.gif`             | a first image of 10 by 6 pixels at (3, 2) of the screen                  | `bgra`     |
| `gif-part-clear.gif`       | the same, with one color of the palette standing for none                | `bgra`     |

The two last are not of the pattern, and no encoder wrote them: a script
wrote each byte by byte. Their screen has a palette of four colors, the
second of them its background color, and the pixel at (x, y) of the image
names the color (x + y) % 4; in `gif-part-clear.gif` a control before the
image names the third color as standing for none. The image data has a clear
code before every two pixels, so that no code is longer than three bits.

### What the programs gave

`frames/ffprobe/<build>/<file>.json` is what a build of `ffprobe` printed for
a file, run as the package runs it: by the command the
[file fixtures](../../file/fixtures/README.md#what-ffprobe-printed) give.
`frames/planes/<file>.<layout>` is what `ffmpeg` wrote of the file's first
frame, in the layout `ffprobe` names for it:

```sh
ffmpeg -nostdin -hide_banner -loglevel error -filter_threads 4 -filter_complex_threads 4 \
  -noauto_conversion_filters -noautorotate -err_detect explode -threads 4 -protocol_whitelist file \
  -f <demuxer> -i /dev/fd/3 \
  -map 0:v:0 -frames:v 1 -pix_fmt <layout> -threads 4 -c:v rawvideo -f rawvideo - 3< <file>
```

Every run ended with 0 and said nothing on its error output. Seven builds
were run on arm64: 4.4.2, 5.1.9, 6.1.1, 7.1.6, 8.0.1, 8.1.2 and 9.1, and 7.1.6
on amd64 too. Each names the same size, layout, range, matrix and siting for
a file, and each writes the same bytes, so the planes are kept once, and the
JSON of the oldest and of the newest build.

Left to itself `ffmpeg` turns `jpeg-turned.jpg` as its Exif data asks. Told
not to, as above, it writes the planes of `jpeg-420.jpg`.

### What the frames' pixels were held against

`frames/expected/<file>.rgba` holds the pixels a reader must make of a file's
planes. A script that shares no code with the package wrote them from the
planes, by the rules the conventions give for each layout and in whole
numbers. They were then compared with what two decoders give of each file:

- **Where nothing is lost and every pixel has its color** (the GIFs, the
  lossless WebPs, the gray JPEG and the JPEG of four inks), the pixels are
  those `ffmpeg` gives when it is asked for RGBA. Pillow gives the same of
  the GIFs and of the lossless WebPs, but for the color of a fully
  transparent pixel, which the two do not agree on.
- **Around a first image that is not the whole of a GIF's screen**, the
  seven builds give alike what the script that wrote `gif-part.gif` and
  `gif-part-clear.gif` wrote as their pixels, with no decoder: the screen's
  background color, opaque, where no color stands for none, and full
  transparency where one does, each fully transparent pixel white. Other
  decoders give other pixels there. Of `gif-part.gif` Pillow puts the first
  color of the palette around the image, in all 213 pixels of it, and
  ImageMagick 7.1.2 gives the image alone, 10 by 6 pixels.
- **Pillow decodes a JPEG and a lossy WebP by other arithmetic**, that of
  libjpeg-turbo and of libwebp. Its pixels differ from these by at most 1
  level in a channel for the lossy WebPs and the gray JPEG, by at most 2 for
  the JPEGs whose color is stored at half the resolution both ways or at the
  picture's own, and by at most 3 for the one whose color is halved across.
- **Asked for RGBA of a picture whose color is stored at a lower
  resolution**, `ffmpeg` gives pixels that differ from these by up to 127
  levels in a channel, in nearly every pixel of the pattern. That conversion
  is the one the planes are read to do without.
