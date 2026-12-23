# Image fixtures

Small pictures whose measures are known from how they were written, for the
tests of the image read (`../read.*.test.ts`). None comes from a third party:
a script wrote each pixel by pixel from the rule below, as an RGBA PNG of 8
bits, chunk by chunk over `zlib` and with no filter, so what a picture holds
is known without measuring it.

| Program | Version                               |
| ------- | ------------------------------------- |
| Python  | 3.14, with zlib 1.2.12, for the files |

## `cutout.png`

A subject with a partly transparent edge, on a ground that is fully
transparent and still holds a color. 25 by 16 pixels.

- The subject is the box from (3, 2) that is 16 wide and 10 high: 3 pixels
  from the left edge, 2 from the top, 6 from the right and 4 from the bottom.
  Every pixel of it is the color (200, 80, 40).
- The outermost pixels of that box, one pixel wide, have the alpha 128: 48
  pixels. The 112 pixels inside them are opaque.
- The 240 pixels around the box have the alpha 0 and the color (0, 255, 0),
  which no measure of a color may count.

So the alpha of its 400 pixels adds up to 48 times 128 and 112 times 255,
34,704, and its mean is 86.76. The middle of the box lies 1.5 pixels to the
left of the picture's and 1 pixel above it.

ImageMagick 7.1.2 gives the same box for it by trimming, and the same mean.

## `residue.png`

`cutout.png` with the ground's color left in the subject. 25 by 16 pixels.

- Three opaque pixels of the subject have exactly the ground's color,
  (0, 255, 0): those at (7, 5), (8, 5) and (12, 9). The box around them
  starts at (7, 5) and is 6 wide and 5 high.
- One pixel of the subject's edge, at (10, 2), has the color (4, 251, 0),
  four levels from the ground's, and the edge's alpha of 128.
- The 240 pixels around the subject still have the alpha 0 and the ground's
  color.

So its opaque pixels have two colors, (200, 80, 40) in 109 of them and
(0, 255, 0) in 3. Of the ground's color exactly, three pixels show, all of
them opaque; within four levels of it a fourth does, which is partly
transparent, and the box around the four starts at (7, 2) and is 6 wide and 8
high. No fully transparent pixel is among them, whatever color it holds.

## `palette.png`

Four colors in stripes, and one pixel off them. 8 by 6 pixels, every one
opaque.

- Each stripe is two pixels wide and of one color, from the left:
  (16, 32, 48), (64, 80, 96), (112, 128, 144) and (160, 176, 192).
- The pixel at (5, 3), in the third stripe, is (121, 128, 141): nine levels
  from that stripe's color in red, and three in blue.

So its pixels have five colors: three of them in 12 pixels each, the third
stripe's in 11, and the fifth in 1. Against the four stripes' colors as a
palette, one pixel is off: the one at (5, 3), whose distance from the nearest
of them is 9 by the largest difference of a channel.

## What the read gives

`expected/<file>.json` is a kept call of one file above: under `arguments`
what `media_image_read` is asked of it beside its path, and under `result`
what `measure` then gives. Between them the three calls ask for every measure
and give every threshold. A result is held without its `path` and its `note`,
which say where the file is and what a result is.

No program reads a PNG, so what is kept is every machine's. Two checks read
these files:

- `../read.fixtures.test.ts` measures each file by its kept call and holds
  the result to what is kept.
- `scripts/check-programs.mjs` does the same through the built command line,
  under Node.js and under Bun, on macOS and on Linux, and holds the path to
  the copy's own.

The rules above say what each number must be; these files hold the whole of
a result to one reading of it. No line of them is written by hand. After a
file or what a result holds has changed, write them again and lay them out:

```sh
bun -e 'import { writeKept } from "./src/core/image/expected.testing"; await writeKept()'
pnpm exec prettier --write src/core/image/fixtures/expected
```
