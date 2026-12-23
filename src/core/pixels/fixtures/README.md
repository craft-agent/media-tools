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
