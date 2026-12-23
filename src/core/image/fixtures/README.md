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
