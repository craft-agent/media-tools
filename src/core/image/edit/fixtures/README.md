# Edit fixtures

Small pictures, and what each operation on pixels must give of them, for the
tests of the operations (`../`). None comes from a third party, and
none was written by this package's code. A script wrote each picture pixel by
pixel, and worked out what every operation gives of it from "How a picture is
changed" in [`docs/conventions.md`](../../../../../docs/conventions.md): in
whole numbers and fractions of whole numbers, with each kernel taken from its
formula, so that nothing is rounded before the one place the conventions
round at. It is a second reading of the conventions that shares no code with
the package, and the package's arithmetic is held to it.

| Program | Version                                                |
| ------- | ------------------------------------------------------ |
| Python  | 3.14, with zlib 1.2.12, for the files and what is kept |
| Pillow  | 12.3.0, which the second reading was held against      |

## The pictures

Each is an RGBA PNG of 8 bits, written chunk by chunk over `zlib` with no
filter. A sample is the upper byte of the pattern the pixel fixtures have
([`../../../pixels/fixtures/README.md`](../../../pixels/fixtures/README.md)):
`v(c, x, y)` for the channel `c` at the pixel `(x, y)`.

| File         | What it holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tones.png`  | 9 by 7, every pixel opaque: the red, the green and the blue of the pattern                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `cutout.png` | 13 by 10. A subject in the box from (3, 2) that is 7 wide and 5 high, of the pattern's colors. Its outermost pixels have the alpha 128, but for the one at (3, 2) with 1 and the one at (9, 6) with 254. The 15 pixels inside are opaque, but for the one at (5, 4) with 37 and the one at (7, 4) with 200. The 95 pixels around the box are fully transparent and hold the color (0, 255, 0)                                                                                                                    |
| `strip.png`  | 5 by 1, every pixel opaque: the upper bytes of `v(0, x, 3)`, `v(1, x, 5)` and `v(2, x, 7)`                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `pocket.png` | 12 by 9, every pixel showing. A ground of the color (16, 200, 64), and on it a subject of the color (200, 60, 30): a frame one pixel wide from (3, 2) to (8, 6) without its four corners, around a pocket of the ground's color, with one pixel of the subject inside the pocket at (6, 4). Four opaque pixels are near the ground's color: (0, 0) is (18, 200, 64), (11, 8) is (16, 197, 66), (5, 3) is (16, 201, 64) and (6, 0) is (21, 200, 64). The pixel at (0, 4) has the ground's color and the alpha 128 |
| `banded.png` | 9 by 7, every pixel opaque. A band of the color (240, 240, 240) two pixels wide along every edge, and inside it a core of the color (30, 30, 200), which no pixel of the edge has, with one pixel of the color (200, 60, 30) in its middle                                                                                                                                                                                                                                                                       |

## What is kept

`cases.json` holds the cases by their kind, one case to a line, as the script
wrote it. A case that gives pixels names them under `expected`:
`expected/<name>.rgba` holds them as 8-bit RGBA in rows from the top, four
bytes a pixel, with the `width` and the `height` the case gives.

| Kind      | A case holds                                                                                                                                                                                                                                                                                                                                     |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `sources` | the size of each picture above                                                                                                                                                                                                                                                                                                                   |
| `weights` | for a `rule`, an axis scaled `from` a length `to` another and one `pixel` of the result: the `first` pixel of the picture whose weight is not 0, the `weights` from that one to the last whose weight is not 0, and what they add up to (`one`)                                                                                                  |
| `nearest` | for an axis scaled `from` a length `to` another, the pixel of the picture each pixel of the result takes                                                                                                                                                                                                                                         |
| `scale`   | a `source` scaled `to` a size by a `rule`: the whole of it, or the `window` of it where the case gives one                                                                                                                                                                                                                                       |
| `mapping` | how a `picture` of a size comes onto a `canvas` by a `mode` at a `place`: the size it is `scaled` to, where it lies (`x`, `y`), and what is `filled` and `cut` on each side; or that the fit is `refused`                                                                                                                                        |
| `fit`     | a `source` fitted onto a `canvas`, with its `mapping`. `fill` is a color or `transparent`, and a fit that scales names its `rule`                                                                                                                                                                                                                |
| `turn`    | `cutout.png` mirrored where `mirror` says so and then turned clockwise by `turn` degrees: the eight orientations                                                                                                                                                                                                                                 |
| `crop`    | the `box` of a `source`                                                                                                                                                                                                                                                                                                                          |
| `trim`    | `cutout.png` cut to the `box` around every pixel of an alpha of `at_least`                                                                                                                                                                                                                                                                       |
| `flatten` | a `source` laid over a `color`                                                                                                                                                                                                                                                                                                                   |
| `remove`  | a `source`, or the picture kept under `after` where the case gives one, with a flat background of a `color` removed within a `tolerance`, `by` a flood or by a key: the pixels that `matched`, those of them a flood `reached` from the edge, and those it did not, `unreached`, with the box around them (`unreached_box`, where there are any) |

The cases reach past what a picture may be, where a rule must hold there too:
the weights of an axis scaled from 5 pixels to 1,000,000,000, and a window of
a picture scaled to 1,000,000,000 by 200,000,000, as a picture that covers a
canvas is scaled past it and only the canvas is made. One axis is scaled from
2,000 pixels to 1, where 65,536ths are handed out among thousands of weights.

The removals hold what a flood reaches and what it leaves: a pocket closed by a
frame that has no corners, which a flood to eight neighbors would enter;
pixels one level off the color and under an alpha; and a second removal that
reaches, through the pixels a first one made fully transparent, a color no
pixel of the edge has.

## What the second reading was held against

Pillow resizes by the same centers, widens a kernel the same way and brings
the weights at an edge back to one, so it was read against the second reading
on opaque pictures, where the two mean one kernel:

- by the nearest pixel, the two give the same pixels;
- by the triangle, which Pillow calls bilinear, pixels at most one level
  apart;
- by Catmull-Rom, which Pillow calls bicubic, pixels at most one level apart
  where a picture is made smaller. Where it is made larger they are up to 13
  apart: Pillow rounds a value and holds it within 0 to 255 after its first
  pass, and the conventions round once, at the end. With the second reading
  taken one axis at a time and rounded between, as Pillow does, they are at
  most two levels apart;
- by the box and a whole factor, the second reading gives the mean of each
  block, a half going up, as counted by hand.

Pillow keeps its weights in other whole numbers than the conventions do, so
no pixel is expected to be the same to the level, and none is held to it.

## What reads these

- The tests of the operations (`../`) hold the package to every case.
- The check with the real programs (`scripts/check-programs-image.mjs`) runs
  the cases a call of `media_image_create` can say through the built command
  line, under Node.js and under Bun, on macOS and on Linux: every `fit`,
  `crop`, `trim`, `flatten` and `remove`, where a removal that starts from
  what another left runs as the two in one call, and each `scale` of a whole
  picture to the size a fit by containing gives. It holds the PNG each call
  writes, as the package reads it back and as `ffmpeg` decodes it, to the
  pixels kept here, and what the result says of the operation to what the
  case says. A `turn` is not among them: the tool turns a picture by the
  orientation its file gives, and a PNG's gives none.
  No case comes out with more than 256 colors and alpha, so the check writes
  one such picture beside them, which a PNG stores as RGBA, and holds the two
  readers to each other on it.
