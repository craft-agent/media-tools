# Systems of assets

An asset that belongs to a set, or that something else lays out, stretches
or cuts up, is bound by rules that lie outside its own picture. This
reference holds how those rules are found, and what breaks when a picture is
changed without them.

## A set and its rules

- **What repeats across a set is the set's rule, whether or not anyone wrote
  it down.** For example, the labels on a set of specimen cards stand in one
  line when the cards lie in a row. A new card with its label set over its
  picture breaks that line, however well it is drawn. What repeats is what
  the files at hand already do, and it settles what the request, the target
  and the settings leave open.
  - Holds when: with the new member among the old ones at the size used,
    each thing the set shares was looked for in it, and the finding says
    which it keeps and which it does not.
- **A color in a set has a job.** Before a color is given a new meaning,
  what it already means in the set is checked. Where red is the one sign of
  an error, red on a sale can be taken for an error.
- **A meaning that color alone carries is lost where the colors cannot be
  told apart**: to a viewer who does not see them as different, and in a
  print that gives the colors one tone. A second sign, such as a shape or a
  word, carries it there.
- **The states a target uses belong to the piece.** A control that is drawn
  at rest may also be used pressed, switched off and chosen, and a mark on
  light and on dark. Where a state the target uses is missing from the set,
  the finding says so.
- **An exception that is not said can become a rule by being copied.** Where
  a new member cannot keep a rule, the exception is named, with what it
  changes for the set. For example, a wide picture joins a set of square
  tiles. Cropped to a square it loses its subject. As a tile of double width
  it is a second shape of the set, and is said to be one.

## Geometry that something else relies on

Some of an asset's geometry is read by whatever uses it. A change to the
picture that no longer matches that geometry breaks something that the
picture alone does not show.

| The asset                        | What relies on its geometry                                     | What breaks                                         |
| -------------------------------- | --------------------------------------------------------------- | --------------------------------------------------- |
| A frame that is stretched        | the lines that divide its corners from its edges and its middle | corner art that crosses a line is stretched with it |
| A sheet of pictures, cut by cell | the size and the place of each cell, read by number             | art that outgrows its cell shows up in the neighbor |
| The same, scaled or smoothed     | pixels at the rim of each cell that can be read without harm    | the edge of one cell bleeds into the next           |
| The frames of one animation      | one point that every frame is placed by, also after trimming    | a frame placed by another point makes a figure jump |
| A mark set in a line of text     | the line the text stands on, and its height                     | the mark rides high or low beside the words         |
| A picture a destination overlays | the area the destination keeps clear or covers                  | a face or a word sits under a button                |

- **Such an asset is checked where it is used.** A frame at the smallest and
  the largest size it is stretched to, a cell beside its neighbors in the
  sheet, at the scale it is drawn at, and a set of frames in motion.
  - Why: a view of the asset at its own size shows none of these faults.
  - Holds when: the finding says in which of its uses the asset was looked
    at, what was found there, and which uses were not at hand.
- **A picture cut from its background can carry a rim of that background.**
  The pixels at its edge are partly transparent, and may still hold the old
  ground's color. On another ground they then show as a line.
  - Holds when: on the ground it will be used on, and on one unlike it in
    brightness and in color, no line shows at the edge.
- **Each size an asset is delivered at is judged for itself.** For example,
  a stroke one pixel wide becomes half a pixel when the picture is halved,
  and can soften.

Where a tool of the package is at hand, `media_file_read` gives the size of
a picture in pixels, where its header gives it, so a frame file of another
size shows in the numbers. Of a picture on a transparent ground,
`media_image_read` gives the box that holds every pixel that is not fully
transparent, and the margin on each side of it. Read for each file of a set
of frames, those boxes can be compared, and a box that jumps shows. The tool
lists the exact colors of the opaque pixels, and counts the pixels that show
and match no color of a given palette. Given a color and a tolerance, it
counts the pixels that show and match that color. Where the color is that of
a background that was cut away, those are candidates for what is left of it,
and they can also be parts of the subject. These are counts of decoded
values, and say nothing of what a color profile, a display or a print makes
of them. Without the tools these go unmeasured, and the finding says that
they were judged by eye.

## A series

- **A series is recognized by what stays, and its members are told apart by
  what changes.** For the covers of a series, the place of the title, the
  face, the mark and one color may stay, while the picture and the words
  change. With everything fixed, one cover cannot be told from the next.
  With too little fixed, the covers are not seen to belong together.
  - Holds when: with several in a row at the size used, they are seen to
    belong together, and each can be told from the others.

## When nothing is to change

- A member that differs from its set because the difference is a signal.
- A rule that is kept though one member would look better without it.
- A picture inside a frame that is stretched, changed only between the lines
  that divide it.
