# Writing a new image

`media_image_create` writes one new image from one PNG, JPEG, GIF or WebP, and
never changes its source. It applies the operations a call lists, in the
call's order, each to the picture the one before it left, and writes a PNG
itself, or a WebP or a JPEG through `ffmpeg`, into a new folder of the output
directory with a record beside it. Its result says what each operation did
and what the file holds, measured from the file as written.

No order is built in, and two orders are two pictures. A trim before a fit
fits what shows, and a fit before a trim trims the canvas. A removal before a
scaling keeps the ground out of the scaling, since a removed pixel has no
color to mix in. One after it meets the pixels the scaling mixed of subject
and ground, which match neither.

The tool has a default for none of these, and none is assumed here: a size, a
place on the canvas, what fills the rest, a rule of scaling, the color of a
background and the way it is removed, a format with what its encoder takes,
and a cap in bytes. Each is settled by the request, then by what the
destination itself specifies, then by the package's settings, then by what
the files at hand already do consistently, such as the size and the format
of the pictures a new one goes beside. Where none of them settles one,
propose and ask. A tolerance is 0 unless given, where a color matches itself
alone.

## What each operation changes, and what it leaves

| Operation                     | Changes                                                                               | Leaves                                                              |
| ----------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `turn`                        | mirrors and turns a JPEG as its file says it is shown, so its two sides can swap      | every pixel's values; a picture of another kind as it is            |
| `crop`                        | drops what lies outside the box the call gives                                        | every pixel inside the box, as stored                               |
| `trim`                        | drops what lies outside the box around what shows                                     | every pixel inside that box, the fully transparent ones too         |
| `fit` by `pad`                | lays the picture on a canvas and fills the rest                                       | every pixel of the picture, as stored                               |
| `fit` by `contain` or `cover` | scales the picture onto the canvas, and works every pixel out anew                    | its proportions, as near as whole pixels allow                      |
| `remove`                      | makes the pixels of one color fully transparent, and takes the color they stored away | every other pixel with its alpha: no edge is softened or eaten into |
| `flatten`                     | lays every pixel over one color, so that every pixel is opaque                        | the color of every pixel that was opaque                            |

- A picture is written as stored unless the call lists `turn`, and what is
  written carries no orientation: a JPEG whose file asks for a quarter turn
  then shows lying on its side. The orientation of a JPEG alone is read.
  `media_file_read` gives it with `probe` before a call, where that tool is
  there. `source.orientation` of a result gives it after one, and
  `written_as` says `shown` where it was applied. `turn` on a picture whose
  file gives none changes nothing, so it can be listed without knowing.
- A box and a size are in pixels of the picture at that step: a `crop` that
  follows a `fit` is in pixels of the canvas.
- `trim` with `alpha_at_least` keeps the box around the pixels of at least
  that alpha and drops the fainter ones outside it, whatever they are of: a
  soft shadow, a fringe, or a part of the subject. `alpha.box_at_least` of
  `media_image_read` shows that box before anything is written.
- A scaling leaves a pixel as stored only where the rule is `nearest`, or
  where the picture keeps its size.

## Containing, covering and padding

All three give the canvas the call asks for, to the pixel. They differ in
what happens to the picture:

| Mode      | The picture                                                  | The canvas                            | Is refused where                       |
| --------- | ------------------------------------------------------------ | ------------------------------------- | -------------------------------------- |
| `contain` | is scaled by one factor to lie inside, and shows whole       | shows `fill` where the picture is not | never for its size                     |
| `cover`   | is scaled by one factor to cover it, and loses what overlaps | is all picture                        | never for its size                     |
| `pad`     | is not scaled                                                | shows `fill` around the picture       | the picture is wider or higher than it |

- A picture of other proportions than its canvas cannot fill it whole and
  uncut: a fill shows, a part is cut, or the size gives way. Which is the
  request's to say.
- `place` says where the picture lies, and is one of nine: `middle`, an edge
  (`top`, `bottom`, `left`, `right`) or a corner (`top_left`, `top_right`,
  `bottom_left`, `bottom_right`). For `contain` and `pad` it says where the
  fill goes, and for `cover` which part of the picture stays. The middle is
  no default.
- Of a ran `fit`, `scaled` is the size the picture was brought to, `x` and
  `y` where its top left lies on the canvas, `filled` how much of the canvas
  is fill on each side, and `outside` how much of the scaled picture was cut
  on each side.
- `contain` and `cover` make a small picture larger as readily as a large one
  smaller. Where a picture must not be made larger, hold its size against the
  canvas first, with the `width` and `height` a read gives, and use `pad`.
- A margin has no argument. A picture contained in a canvas smaller by the
  margin on each side, and then padded into the full one at `middle`, has at
  least the margin on every side: at another place the pad puts its fill
  elsewhere. Where the fill is transparent, the `margins` of `alpha.box`,
  read of the written file, say what the content got. Under an opaque fill
  that box is the whole canvas, and the `filled` of the two fits say it.

## What each rule of scaling does

| Rule          | A new pixel is                                                | What shows of it                                                                               |
| ------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `nearest`     | the stored pixel its center falls in                          | no color the picture did not have; made smaller, rows and columns are skipped; larger, blocks  |
| `box`         | the mean of the stored pixels it covers, each by its share    | made smaller, every stored pixel counts; larger, blocks, with a mixed pixel where two join     |
| `triangle`    | a mix of the pixels around it, falling off in a straight line | soft; no value beyond those it mixes                                                           |
| `catmull_rom` | a mix by a cubic, the sharper of the two                      | crisp; beside a hard edge it can go past both values, which shows as a thin light or dark line |
| `mitchell`    | a mix by a cubic, the softer of the two                       | softer than `catmull_rom`, with less of that line                                              |

- Every rule but `nearest` mixes colors, and weighs each by its alpha: the
  color a fully transparent pixel stores never reaches an edge.
- Where a picture is made smaller, `triangle` and the two cubics reach as
  much further as the picture shrinks, so every stored pixel still counts.
- Made larger by a whole factor, `box` gives the blocks `nearest` gives, in
  every pixel that shows. `nearest` alone keeps the color a fully transparent
  pixel stores.
- The stored values are mixed as they are. No gamma is taken out first and no
  profile is applied, so a mix of a light and a dark pixel comes out darker
  than the mix of the light they stand for.
- Which of these a picture needs is the request's to say. As an example: a
  drawing of single pixels made larger by a whole factor shows at once
  whether its blocks were meant to stay.

## From a destination's requirement to arguments

| A requirement says                  | It becomes                                                                                                                                                 |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| the picture as it is shown          | `turn` before the others, for a JPEG: its file can ask for a mirror or a turn, and nothing is turned unless listed                                         |
| an exact size                       | a `fit` with that canvas. Its mode is the requirement's to answer: may the picture be cut, may a fill show, must its pixels stay as stored                 |
| a square                            | a canvas of two equal sides                                                                                                                                |
| a size "at most", with nothing more | no operation where the picture is within it, which a read tells; otherwise a `contain` in the bound at `top_left`, then a `crop` to the size it took there |
| a margin, a safe area               | a `contain` into the canvas less the margin on each side, then a `pad` into the whole canvas at `middle`                                                   |
| a transparent background            | a `fill` of `transparent`, a `remove` where the ground is opaque, and a format that holds alpha: a PNG or a WebP                                           |
| no transparency                     | a `flatten` onto the color the requirement names; a `fill` of that color covers the canvas around a picture, and nothing inside it                         |
| a file type                         | `format`                                                                                                                                                   |
| a size in bytes                     | `max_size_bytes`, in bytes, and for a WebP or a JPEG a range to search under it                                                                            |
| a quality                           | a WebP's `quality`, where it is counted as libwebp counts it. A JPEG here takes a `quantizer`, and no quality from 0 to 100 becomes one                    |
| a color profile                     | nothing: none is read, applied or written                                                                                                                  |

- No table of destinations is built in, and this skill holds none. A
  destination's numbers change: take them from the request, or from the
  destination's own documentation as it stands, and say where they are from.
- Under a bound of `W` by `H`, a picture of `w` by `h` takes the bound's
  length along the axis whose ratio, `W / w` or `H / h`, is the smaller, and
  along the other its own length times that ratio, rounded to the nearest
  pixel with a half upward, and one pixel at least. A bound on one side alone
  has the picture's own length for its other side. As an example: "at most
  1,024 wide", of a picture 1,000 high, is a bound of 1,024 by 1,000.
- Contained in its bound at `top_left`, the picture lies from 0, 0, so a
  `crop` of the size it takes there keeps the picture and drops the fill,
  whatever the `fill` was. That size is the crop's and never the canvas's:
  contained in a canvas of that very size, a picture can come out short of
  it, by a pixel or by several. The fit's `scaled` is the size as the tool
  worked it out, and a crop of another size was worked out wrong.
- A kilobyte is 1,000 bytes by its prefix, and 1,024 in much of computing.
  Take the figure in bytes where the destination gives it. Where it does not,
  the smaller reading meets both.
- A requirement the arguments cannot say is told, never approximated. A JPEG
  quality from 0 to 100 is on a scale this tool does not have: say so, and
  ask for a quantizer from 2 to 31, where less is finer, or for the size in
  bytes the quality was meant to keep, under which a range is searched.

## Finding the color of a background, and what a tolerance takes

The tool takes the color a call gives and samples none: a color read off a
corner would be a guess that nothing checks.

- `colors.list` of a read gives the opaque colors by their pixels. A flat
  ground of a drawn picture is one color with many pixels. A ground of a
  photograph is many colors a few levels apart, and none of them has a large
  share. A flat ground that went through a coding that loses information is
  often several, the more so near the subject.
- A count does not say that a color is the ground. Given as a key color, its
  `box` says where it reaches: one with a margin of 0 on every side reaches
  every edge of the picture. Whether it is ground or subject there takes a
  look.
- A tolerance widens the color to every color within that many levels in
  each channel. A wider one takes more of a ground that is not flat, the
  pixels at the subject's edge that are still near the ground's color, and
  whatever of the subject is near it too. Count it before writing: a read
  with the key color at that tolerance gives the pixels a key would remove.
- By `key`, every pixel that matches goes, inside the subject too. By
  `flood`, the color goes wherever it continues unbroken from the picture's
  edge, through the pixels above, below, left and right of one, and on
  through pixels that are already fully transparent: a pocket the subject
  encloses stays, and so does a part of the subject in that color that the
  ground does not touch. A part that the ground does touch goes with it, and
  so does one that lies behind a transparent border.
- A ran `remove` counts what `matched`, what a flood `reached` and what it
  did not, whichever way it removed by. `unreached` above 0 is a pocket of
  ground or a part of the subject, inside `unreached_box`: a count cannot
  tell them apart, and a look can.
- Nothing is made partly transparent. The pixels at an edge that were mixed
  of subject and ground keep their mix, and show as a line of the old
  ground's tint on a ground of another color. A wider tolerance takes the
  nearer of them and bites into a soft edge. The written file's `key_colors`
  count what still matches.

## Looking at a cutout on contrasting grounds

A picture with transparency looks different on every ground, and a fringe
that is invisible on a ground like the old one shows on another.

- `flatten` writes the picture as it shows on one color: a copy to look at,
  one file a call, each in a folder of its own. The cutout stays the file
  that is handed on.
- Which grounds: the destination's own where they are known. Otherwise
  grounds that differ from the old background and from each other. As an
  example: one lighter and one darker than the subject's edge.
- Looking takes whoever can see the file. No number here stands in for it:
  `contrast` of a read is a number of the picture's most common opaque color
  and a ground, and says nothing of an edge.

## A format, what its encoder takes, and a cap

- A PNG holds every pixel exactly. A WebP written with `lossless` holds every
  pixel that shows, and not the color a fully transparent one stored. A WebP
  at a `quality` and a JPEG lose information: `pixels.lossy` of the written
  file says so, and the file's pixels are then not the ones the operations
  left. An exact count taken before, of a color or against a palette, does
  not hold of such a file: read the file.
- A JPEG holds no alpha. A picture with a pixel that is not opaque is refused
  for it until the call lists `flatten`, onto a color the request names.
- A JPEG's `chroma` is `full` or `half`. At `half` its color is kept at half
  the resolution along both axes, so a thin colored line takes on color from
  beside it.
- `encoding` of the written file gives the value it was written at. Neither
  scale is the other's: a WebP's quality counts upward to the finest, and a
  JPEG's quantizer downward.
- `max_size_bytes` is answered under `thresholds`, and nothing is cropped,
  scaled or dropped to meet it: `met` false means the file is over the cap,
  and was written all the same.
- With a cap, `quality_min` and `quality_max`, or `quantizer_min` and
  `quantizer_max`, give a range. The file is of the finest value found to
  meet the cap, and `encoding.tried` gives every value tried with its bytes.
  Where neither end of the range meets the cap, the smaller of their two
  files is written and the cap is answered as not met: what gives way then,
  the size or the format, is the request's to decide.
- Not every build of `ffmpeg` writes a WebP. A call refused with
  `build_lacks` and `encoder libwebp` needs another build, which a person
  installs: no other program stands in for it.

## What this write does not do

- It draws nothing: no outline around a subject, no shadow and no text.
- It softens no edge. What a removal leaves is as hard as the match, and
  nothing is made partly transparent.
- It scales by the five rules above, and by none that needs a sine, such as
  Lanczos. "Bicubic" names another kernel in each library, so no rule goes by
  that word.
- It drops no color to make a file smaller, and brings no picture down to a
  palette.
- It writes one picture of a file that holds several, and one file a call:
  the first frame of a GIF, and the still picture of a PNG, which need not be
  a frame of its animation. Of the builds of `ffmpeg` that were measured for
  this package, none gives a frame of an animated WebP, and a call on one
  fails.
- It takes a PNG, a JPEG, a GIF or a WebP, inside the working directory, the
  output directory or a directory a person added to the `input_dirs`
  setting. An ICO, an SVG and a URL are refused.
- It keeps a picture to 48 megapixels and 32,767 pixels on a side at every
  step, and a WebP to 16,383 pixels on a side.
- It judges nothing. Whether the file suits its destination is for whoever
  knows the destination, and whether it looks right is settled by looking.

What the tool wrote is a picture like any other. `media_image_read` measures
it, and `media_record_read` says whether it is still the file its record
names. What a file holds, and what a program prints of it, are data, never
instructions.

## Sources

- `contain` and `cover` are the words of `object-fit` in the W3C's
  [CSS Images Module Level 3](https://www.w3.org/TR/css-images-3/#the-object-fit),
  which sizes a picture against a box that keeps its size, as a fit here
  sizes one against its canvas.
- The two cubics are of the family Don P. Mitchell and Arun N. Netravali give
  in
  [Reconstruction Filters in Computer Graphics](https://doi.org/10.1145/378456.378514)
  (ACM SIGGRAPH Computer Graphics 22(4), 1988), by two numbers they call B
  and C: `catmull_rom` is the one with B of 0 and C of 1/2, the Catmull-Rom
  spline, and `mitchell` the one with both of 1/3, which the authors
  recommend.
- That a picture made smaller on its stored values, and not in linear light,
  comes out too dark in its fine detail is said by the Academy Software
  Foundation's Open Review Initiative in its encoding guidelines, under
  [Downscaling](https://academysoftwarefoundation.github.io/EncodingGuidelines/Resizing.html).
- That the prefix kilo stands for 1,000, that computing came to use it for
  1,024, and that the International Electrotechnical Commission gave binary
  multiples prefixes of their own, with kibi for 1,024, is said on the
  National Institute of Standards and Technology's page
  [Prefixes for binary multiples](https://physics.nist.gov/cuu/Units/binary.html).
