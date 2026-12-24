---
name: media-motion-craft
description: 'Use when a clip, an animation or a film of an interface is made, revised or reviewed, and the question is how an effect is carried out in time: how long a move takes and how it is shaped, whether a cut joins or breaks, whether a viewer can follow what a pointer did, whether an explanation holds with the sound off, what to ask of a generated shot, and what a review of motion can claim ("it feels floaty", "the animation looks robotic", "the cut is jarring", "I cannot follow the demo", "it stutters", "write a brief for the shot", 動きが硬い, ふわふわしている, もっさりしている, カクつく, カットのつながりが不自然, テンポが悪い, デモ動画が分かりにくい, 動画生成の指示を書いて). Covers timing and spacing, continuity, explanation and performance, an interface in a produced piece, the review of motion, and a brief for a generated shot. The request and the target decide the motion: the skill holds no taste of its own. Not for choosing a direction, composing a still, shaping sound, measuring a file, or motion on a real web page, which belongs to craft-agent/web-ui-tools.'
---

# Carrying an effect out in time

A clip does what it does by how long things take, by how they start and
stop, by what a cut keeps and what it breaks, and by how much time a viewer
is given. This skill holds that knowledge for a produced piece: a clip, an
animation, a tour of a product, an explanation, an advertisement.

It assigns no roles and prescribes no process. Who asks, who makes and who
accepts are the request's to say, and so is every limit on time, on attempts
and on what may be changed.

## Whose taste decides

More than one way of moving can serve a purpose, and this skill holds none
of its own. Each choice is settled by the first of these that settles it:

1. **The request**: what the person asked for.
2. **What the target itself specifies**: a brand's guide to motion, the
   marks on a project's timeline, a length or a frame rate a destination
   documents.
3. **The package's settings**. They say which tools are on and where a file
   may be written, and nothing of how a thing moves.
4. **What the files at hand already do consistently**: how every title of a
   series arrives, how long every card holds.

Where none of them settles a choice, propose and ask. Never fill the gap
with a preference, and never take an example of this skill for a rule: a
held frame, a hard cut, a move at one speed and no move at all are as right
as their opposites.

## A complaint and its cause

A complaint about motion names an effect, and not its cause: "floaty",
"robotic", "jarring", "too fast". A change tests a cause, and leaves alone
what the complaint does not depend on. Where the cause may lie, and which
reference holds it:

| What is said                                                                     | Where the cause may lie                                                          | Read                                                                 |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| "floaty", "robotic", "stiff", "it has no weight", "too fast"                     | the length and the shape of a move, its start and stop, holds                    | [Timing and spacing](references/timing-spacing.md)                   |
| "jarring", "I lost track", "the cut feels wrong"                                 | whether a cut joins or breaks, what carries it, what a dissolve is taken to mean | [Continuity](references/continuity.md)                               |
| "I do not see what changed", "the background distracts", "the mouth looks wrong" | words and picture, what the picture carries, a figure that speaks                | [Explanation and performance](references/explanation-performance.md) |
| "I cannot follow the demo", "what was clicked?"                                  | cause and answer, the speed of a demonstration, emphasis                         | [An interface in a produced piece](references/interface-motion.md)   |
| "it stutters", "was this checked?"                                               | frames and playing, the times of the file, what a review says                    | [The review of motion](references/motion-review.md)                  |
| The shot is to be generated                                                      | what the brief says, what is placed and what is found                            | [A brief for a generated shot](references/shot-brief.md)             |

The rows are no sequence. One reference is read for the question at hand,
and a small fix may need none.

## Watching

- **Motion is judged by playing it at its real speed, with its sound where
  it has one.** A finding about how a move feels says that the clip was
  played, which stretches of it, and at what size.
- **Frames taken from a clip show where things are, and with their times,
  for how long.** They show a pose, a place, a jump between two neighbors,
  and how long a hold lasts where its start and its end are among them. They
  do not show how a move reads, or whether picture and sound meet.
- **A clip is judged as it will be watched.** On a phone or on a wall, once
  or in a loop, with the sound on or off.
- **What was not watched is reported as not watched.**

Where a tool of the package is at hand, `media_file_read` gives facts about
a clip, each with its method: the size in pixels as stored and as shown, the
durations its header gives, and the two frame rates read or estimated from
the header, neither of which tells how the frames are spaced. Where it
decodes the file, it counts the frames and gives when the first and the last
come, and whether their times fit one even spacing, to within a tick of the
file's time base. It does not look at what the frames show, and none of this
says how a clip moves. Without the tool these facts go unmeasured, unless
something else measured them. Where nothing did, what is said of a length, a
frame rate or a stutter is an impression, and is reported as one.

## What this skill does not hold

- Which effect is wanted, and what a change must leave alone:
  `media-creative-direction`.
- How a frame is composed, and how a piece sounds: `media-visual-craft` and
  `media-sound-craft`.
- What a measure means: the skill of the file toolset says that of its tool.
- Motion on a real web page: `webui-motion` of craft-agent/web-ui-tools.
- Whether a thing may be used. Nothing in this skill settles a right.
