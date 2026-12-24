---
name: media-creative-direction
description: 'Use when a picture, a clip or a sound needs a direction before it is made or changed, or still misses its aim after revisions and nobody can say why: finding what to take from a reference, choosing between concepts, saying what a change must leave alone, turning a mood or a metaphor into a result that can be checked, and finding why a result falls short ("make it more cinematic", "something like this reference", "it feels off", "which concept is stronger", "we keep revising and it is still not right", 方向性を決めて, このリファレンスみたいに, 雰囲気を合わせて, なんか違う, もっとシネマティックに, A案とB案どっちがいい, 何度直してもしっくりこない). Covers what a direction says, what a reference can and cannot show, and how a critique tests a cause. The request and the target decide the look and the sound: the skill holds no taste of its own. Not for carrying out visual, motion or sound craft, for measuring a file, for an edit whose every bound is given (a trim, a conversion), or for the design and the motion of a real web page, which belong to craft-agent/web-ui-tools.'
---

# Giving a picture, a clip or a sound a direction

A direction says what a piece should do to its audience, and what in the
piece could do that. This skill holds what it takes to find a direction, to
choose among several, to say it so that the result can be checked, and to
tell why a result falls short.

It assigns no roles and prescribes no process. Who asks, who makes and who
accepts are the request's to say, and so is every limit on time, on attempts
and on what may be changed.

## Whose taste decides

More than one look and more than one sound can serve a purpose, and this
skill holds none of its own. Each choice is settled by the first of these
that settles it:

1. **The request**: what the person asked for.
2. **What the target itself specifies**: a brand's guide, the style sheet of
   a series, a requirement a destination documents.
3. **The package's settings**. They say which tools are on and where a file
   may be written, and nothing of a look or a sound.
4. **What the files at hand already do consistently**: the weight every
   title of a series has, the level every episode is mixed at.

Where none of them settles a choice, propose and ask. Never fill the gap
with a preference, and never take an example of this skill for a rule: a
held frame, a hard cut, silence, symmetry and a plain surface are as right
as their opposites.

## When a direction is the question

A direction is the question where a reference was given and what is wanted
of it is open, where two or more concepts compete, where the feedback names
a feeling and nothing else ("warmer", "more premium", "it feels off"), and
where a piece has been revised and the complaint has stayed.

It is not the question where every bound of an edit is given: a range to
keep, a given format, a given size together with how the picture is fitted
to it. Such an edit does not become a matter of taste because it is
made to a picture or a sound. Nor is a direction the question where the
piece already does what it is for. The finding is then that nothing needs to
change, and it says what shows that.

## What a direction says

A direction that can be acted on and checked says four things:

- **The effect**: what the audience should notice first, feel, or be able to
  do afterwards.
- **What could produce it**, as something that can be seen or heard: an
  order of reading, a contrast between two shots, a hold, a silence before a
  name.
- **What must stay**: a wording, an identity, a timing, a region of a
  picture, each named.
- **What would show that it worked**, and how the piece is to be looked at
  or listened to for that: at which size, at which speed, beside what.

The fourth is the evidence for the other three. What neither the effect nor
a constraint depends on is left open, and a result can match every value a
direction fixed and still miss the effect.

## What binds

A direction is bound by what was settled: by the request, by the target, or
by an answer the person gave. An observation is evidence, and a proposal is
an offer. Neither binds, however often it is repeated. A choice made while a
direction is carried out can be a good one, and it becomes a rule for the
next piece only where someone makes it one. What nobody has settled is said
to be open.

## Which reference answers which question

| Question                                                                                                         | Read                                                           |
| ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| What in this reference is wanted, and what of it can be carried into a new piece?                                | [Reading a reference](references/reference-reading.md)         |
| Which direction serves the purpose, and what must a change leave alone?                                          | [A direction and what it protects](references/direction.md)    |
| How is a direction said so that the result can be held against it, and what changes when parts are put together? | [A result that can be checked](references/checkable-result.md) |
| Why does a result fall short, and which change would test the reason?                                            | [Critique and revision](references/critique.md)                |

These are four questions and no sequence. Any of them can come first, and a
small request may need one of them or none.

## What evidence shows

A finding holds for what was looked at or listened to, in the form it was
in. What is at hand can be less than the piece:

| What is at hand          | What it leaves open                        |
| ------------------------ | ------------------------------------------ |
| A description in words   | whatever its writer did not put into words |
| A picture scaled down    | detail smaller than the scaling kept       |
| Frames taken from a clip | what happens between them, and the sound   |
| The numbers of a sound   | how it sounds                              |
| A part of a piece        | the rest of it                             |

- **What was not looked at or listened to is reported as not looked at or
  not listened to.**
- **A file can be right in every measure while the piece does nothing to its
  audience.** The right size, the right length and the right loudness are
  evidence that those are right, and none that the effect arrives.
- **A reference alone permits nothing.** It does not say that a thing in it
  may be used.
- **That an effect is wanted does not show that it can be had.** Whether the
  means at hand can produce it is found by trying.

Where a tool of the package is at hand, it gives facts a direction can lean
on, each with its method:

- `media_file_read`: what kind of file it is, its size in pixels as stored
  and as shown, and the duration its header gives.
- `media_image_read`: how much of a picture is transparent, where its
  content sits and with which margins, which colors it holds, and the
  contrast ratio between its most common opaque color and a backdrop.
- `media_audio_read`: how loud a sound is, how close its peaks come to full
  scale, and where it is silent.

None of them says how a piece looks or sounds. Without them these facts go
unmeasured, unless something else measured them. Where nothing did, what is
said of a size, a margin or a loudness is an impression, and is reported as
one.

## What this skill does not hold

- How an effect is carried out: in pixels `media-visual-craft`, in time
  `media-motion-craft`, in sound `media-sound-craft`.
- What a measure means: the skill of each media toolset says that of its
  tools.
- The look and the motion of a real web page: `webui-design-craft` and
  `webui-motion` of craft-agent/web-ui-tools.
- Whether a thing may be used. Nothing in this skill settles a right.
