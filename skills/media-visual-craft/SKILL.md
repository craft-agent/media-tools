---
name: media-visual-craft
description: 'Use when a still picture is made, revised or reviewed, and the question is how an effect is carried out in it: what is read first on a card, a poster or a thumbnail, whether its type can be read, why a surface looks flat, whether a mark holds at small size, how a character keeps its identity across poses, whether a new piece fits its set, and what to ask of a generated image ("this poster feels cluttered", "the title is hard to read", "these icons do not match", "it looks flat", "the mascot does not look happy", "write a brief for the image", レイアウトを整えて, 文字が読みにくい, アイコンに統一感がない, のっぺりしている, 立体感を出して, キャラクターのポーズ, 画像生成の指示を書いて, 日本語の文字組み). Covers composition, typography, text set in Japanese, surface and light, symbols and characters, systems of assets, and a brief for a generated image. The request and the target decide the look: the skill holds no taste of its own. Not for choosing a direction, for motion or sound, for measuring a file, or for the design of a real web page, which belongs to craft-agent/web-ui-tools.'
---

# Carrying an effect out in a picture

A picture does what it does by what is read first in it, by how its type is
set, by how light falls on its surfaces, and by how its shapes hold at the
size they are used at. This skill holds that knowledge for a still picture:
a card, a poster, a thumbnail, a title, an icon or a set of icons, a
character, a kit of parts.

It assigns no roles and prescribes no process. Who asks, who makes and who
accepts are the request's to say, and so is every limit on time, on attempts
and on what may be changed.

## Whose taste decides

More than one look can serve a purpose, and this skill holds none of its
own. Each choice is settled by the first of these that settles it:

1. **The request**: what the person asked for.
2. **What the target itself specifies**: a brand's guide, the rules of a
   set, a requirement a destination documents.
3. **The package's settings**. They say which tools are on and where a file
   may be written, and nothing of a look.
4. **What the files at hand already do consistently**: the rounding every
   card of a set has, the weight every title has.

Where none of them settles a choice, propose and ask. Never fill the gap
with a preference, and never take an example of this skill for a rule:
symmetry, a plain surface and a crowded page are as right as their
opposites.

## A complaint and its cause

A complaint about a picture names an effect, and not its cause: "cluttered",
"flat", "cheap", "hard to read". A change tests a cause, and leaves alone
what the complaint does not depend on. Where the cause may lie, and which
reference holds it:

| What is said                                                      | Where the cause may lie                                 | Read                                                       |
| ----------------------------------------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------- |
| "cluttered", "nothing stands out", "empty", "unbalanced"          | the order of reading, grouping, empty space, the frame  | [Composition](references/composition.md)                   |
| "hard to read", "the text is too small", "the title looks wrong"  | weight, space, line breaks, the ground behind the type  | [Typography](references/typography.md)                     |
| The text is in Japanese                                           | glyphs, line breaks, marks, text that runs down         | [Text set in Japanese](references/japanese-text.md)        |
| "flat", "plastic", "muddy", "it floats"                           | light and dark, edges, highlights, shadows              | [Surface and light](references/surface-light.md)           |
| "the icons do not match", "what is it?", "it does not look happy" | outline, weight across a set, pose, what stays          | [Symbols and characters](references/symbols-characters.md) |
| "it does not fit the set", "it breaks when stretched"             | the rules of the set, geometry that something relies on | [Systems of assets](references/asset-systems.md)           |
| The picture is to be generated                                    | what the brief says, and what it leaves out             | [A brief for a generated image](references/image-brief.md) |

The rows are no sequence. One reference is read for the question at hand,
and a small fix may need none. For text in Japanese, the reference on it is
read alongside the one for the question.

## Looking

- **A picture is judged at the size it is used at, among what it is used
  beside, on the ground it sits on.** A finding says how the picture was
  looked at, and whether what showed it scaled or cropped it.
- **Enlarged, a picture shows a cause or an exact detail. It does not show
  how the picture reads in use.** A finding about what is read first, or
  about what can be made out, is made at the size the picture is used at.
- **A picture is not judged from its description.** A brief, the code that
  draws a picture and the name of a file say what was meant. What was made
  is seen in the picture.
- **What was not looked at is reported as not looked at.**

Where a tool of the package is at hand, it gives facts about a picture, each
with its method:

- `media_file_read`: what kind of file it is, and its size in pixels as
  stored and as shown, where its header gives them.
- `media_image_read`: how much of a picture is transparent, the box that
  holds every pixel that is not fully transparent with the margin on each
  side, the exact colors of its opaque pixels, the pixels that show and
  match no color of a given palette, the pixels that show and match a given
  color, and the contrast ratio between its most common opaque color and a
  backdrop.

Neither says how a picture looks. The counts are of decoded values, and say
nothing of what a color profile, a display or a print makes of them. Without
the tools these facts go unmeasured, unless something else measured them.
Where nothing did, what is said of a size, a margin or a color is an
impression, and is reported as one.

## What this skill does not hold

- Which effect is wanted, and what a change must leave alone:
  `media-creative-direction`.
- How a picture moves, and how it sounds: `media-motion-craft` and
  `media-sound-craft`.
- What a measure means: the skill of the image toolset says that of its
  tool.
- The look of a real web page: `webui-design-craft` of
  craft-agent/web-ui-tools.
- Whether a thing may be used. Nothing in this skill settles a right.
