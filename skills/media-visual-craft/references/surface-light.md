# Surface and light

A surface is read by how light falls on it: where it is light, where it is
dark, and how the one passes into the other. This reference holds what gives
a shape its form, what tells one material from another, and what a finish
laid over a shape can and cannot add.

## Form

- **Form is carried by light and dark, and by the edge between them.** A
  ball is told from a disc by a lit side, a side in shadow and the turn
  between them. A box is told by planes of different value that meet at
  edges.
  - Why: a grain or a texture that does not follow the form leaves the shape
    as flat as it was, with a finish on it.
  - Holds when: the picture in gray, with its color taken out, still shows
    which way each surface faces.
- **The lit sides and the shadows of a picture can be accounted for by the
  same lights.** Whether there is one light or several, each can show in
  what it reaches. Where a lit side has no light that could have made it,
  the parts can read as taken from different pictures. Across a set, where
  the light comes from can be one of the set's rules.
  - Holds when: for each lit side and each shadow, a light of the picture
    can be named that makes it.
- **Values that lie close together run into one where a picture is
  small.** What a turn still shows is judged at the size the picture is used
  at, and not at the size it was made at.

## Edges

- **An edge is hard, soft or lost, and each can say something else.** A hard
  edge can mark where a surface ends or turns sharply. A soft edge can mark
  a rounding, the rim of a shadow, or a thing out of focus. An edge lost
  into a neighbor of the same value joins the two shapes into one.
  - Why: where every edge is equally hard a picture can read as cut out of
    paper, and where every edge is soft, as out of focus. Either can be the
    style, and then it is chosen.
- **Among like surroundings, a hard edge draws the eye more than a soft
  one.** Where the hardest edges of a picture lie is part of its order of
  reading.

## Materials

- **A material is told by what it does with the light that reaches it.**
  What it does shows differently with the size of the light, the shape of
  the thing and the place it is seen from, so each of these is a cue and no
  proof.
  - A smooth surface can show the shape of a light, or of what surrounds it.
    The rougher the surface, the wider that reflection spreads, until no
    shape is left in it.
  - Metal can tint what it reflects with its own color.
  - A grain that runs one way, as in brushed metal or combed hair, can
    stretch a highlight into a band across the grain.
  - A material that light passes into, such as wax, a leaf or skin, can glow
    where it is thin and lit from behind.
  - Clear glass lets through what is behind it, and can bend the view.
  - Why: a cue of another kind can name another material than the one that
    was meant.
  - Holds when: beside a photograph of the real material, under like light
    and from a like place, the cue that tells the material was found in the
    picture.

## Shadows

- **A cast shadow ties a thing to its ground.** Where a thing touches the
  ground its shadow is sharpest. A thing without a shadow at the place of
  contact can read as floating.
- **How soft the edge of a shadow is follows from two things.** Under one
  light, the edge spreads as the gap grows between the thing that casts the
  shadow and the surface it falls on. At one gap, a light that looks larger
  from the thing gives a broader edge, and a light that looks small, being
  small or far off, a harder one.
- **A shadow is lit too.** Light from the sky and from surfaces nearby can
  color it. A shadow painted black can read as a hole, which a graphic style
  may want.
  - Holds when: each shadow in the picture can be accounted for by its
    lights, and each thing that was meant to stand on a ground reads as
    standing on it.
- **A shadow under a flat shape says height.** Under like light, the farther
  such a shadow is set off and the softer it is, the higher the shape seems
  to float above its ground. Where a set has a rule for this, shapes at one
  height carry one shadow.

## A flat style

- **In a flat style a shape is told from its neighbor by a difference in
  value or in hue, and a difference in hue alone is lost wherever color
  is.** For example, two leaves that overlap, both in flat fills, are told
  apart where they cross if one is lighter than the other. Two greens of one
  value are told apart only while the greens can be.
  - Holds when: with the color taken out, each shape that was meant to be
    told apart by value still is.

## Color against color

- **A color is seen against its neighbors.** The same gray looks light on
  black and dark on white, and a color looks stronger beside a dull one. So
  a color is judged where it sits, and not on a swatch.
- **A finish belongs to a size.** A grain finer than the picture can show at
  the size it is used at disappears, or is left as dirt where the picture is
  compressed. A grain coarser than the forms breaks them up.
  - Holds when: at the size the picture is delivered at, after whatever
    compresses it on its way, the finish still reads as meant and the forms
    under it still read.

Where a tool of the package is at hand, `media_image_read` lists the exact
colors of a picture's opaque pixels, the most common first, up to a limit it
is given, and counts how many there are in all. The fills of a flat picture
can stand in that list, and so can the blended pixels of a soft edge, where
they are opaque. Given a palette and a tolerance, the tool counts the pixels
that show and match no color of the palette. These are counts of decoded
values. They say
nothing of how visible a difference is, or of what a color profile, a
display or a print makes of the values. Without the tool, colors are
compared by eye, and the finding says so.

## When nothing is to change

- A picture that is flat on purpose, where the shapes carry it.
- A cut-out look with every edge hard.
- Black shadows in a style that is built on them.
