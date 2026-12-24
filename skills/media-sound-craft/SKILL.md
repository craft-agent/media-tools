---
name: media-sound-craft
description: 'Use when a sound is made, revised or reviewed, and the question is how an effect is carried out in it: what an effect tells of a material, a distance and a place, what a listener can hold on to in a piece of music, how a voice, music and effects make room for one another, what a spoken line is for and where it rests, what to ask of generated audio, and what a review by listening can claim ("the effect sounds cheap", "the music is busy under the voice", "the narration sounds flat", "the melody does not stick", "which take is better", "write a brief for the music", 音がしょぼい, 迫力がない, ナレーションが棒読み, 声が聞き取りにくい, BGMがうるさい, 効果音が合っていない, 聴き比べて, 音楽生成の指示を書いて). Covers the design of a sound, composition, arrangement, a spoken performance, speech in Japanese, a brief for generated audio, and review by listening. The request and the target decide the sound: the skill holds no taste of its own. Not for choosing a direction, composing a picture, editing the timing of a clip, measuring a file, or working a voice or a generator.'
---

# Carrying an effect out in sound

A sound does what it does by what it tells of the thing that made it, by
what a listener can hold on to, by which part leads at each moment, and by
how a voice says its words. This skill holds that knowledge for an effect, a
piece of music, a spoken line, and a piece that has several of them.

It assigns no roles and prescribes no process. Who asks, who makes and who
accepts are the request's to say, and so is every limit on time, on attempts
and on what may be changed.

## Whose taste decides

More than one sound can serve a purpose, and this skill holds none of its
own. Each choice is settled by the first of these that settles it:

1. **The request**: what the person asked for.
2. **What the target itself specifies**: a brand's sound, the list by which
   a series reads its names and numbers, a loudness or a length a
   destination documents.
3. **The package's settings**. They say which tools are on and where a file
   may be written, and nothing of a sound.
4. **What the files at hand already do consistently**: the level every
   episode stands at, the voice every line of a series is read in.

Where none of them settles a choice, propose and ask. Never fill the gap
with a preference, and never take an example of this skill for a rule:
silence, a dry voice, a figure that repeats unchanged and an even reading
are as right as their opposites.

## A complaint and its cause

A complaint about a sound names an effect, and not its cause: "cheap",
"busy", "flat", "small". A change tests a cause, and leaves alone what the
complaint does not depend on. Where the cause may lie, and which reference
holds it:

| What is said                                                | Where the cause may lie                                  | Read                                                     |
| ----------------------------------------------------------- | -------------------------------------------------------- | -------------------------------------------------------- |
| "cheap", "fake", "it does not fit the picture", "robotic"   | what a sound tells, its beginning, body and end, repeats | [The design of a sound](references/sound-design.md)      |
| "it does not stick", "it wanders", "it feels rushed"        | a figure that returns, phrases, a line, pulse and pace   | [Composition](references/composition.md)                 |
| "busy", "I cannot hear the voice", "it sounds small"        | who leads, making room, where things stand               | [Arrangement](references/arrangement.md)                 |
| "flat", "it does not land", "it sounds insincere"           | what a line is for, which words carry it, where it rests | [A spoken performance](references/spoken-performance.md) |
| The speech is in Japanese                                   | accent, readings, numbers, length, the end of a sentence | [Speech in Japanese](references/japanese-speech.md)      |
| The sound is to be generated                                | what the brief says, and how what came back is checked   | [A brief for generated audio](references/audio-brief.md) |
| "which is better?", "is it loud enough?", "was it checked?" | a measure and a listening, two versions, the conditions  | [Review by listening](references/listening-review.md)    |

The rows are no sequence. One reference is read for the question at hand,
and a small fix may need none. For speech in Japanese, the reference on it
is read alongside the one for the question.

## Listening

- **How a sound sounds is said by someone who listened.** A finding says who
  listened, to which stretch, and through what.
- **A measure is not a listening.** It does not say how a sound sounds,
  whether speech is clear, or whether a balance is right.
- **Words that were written out show what whoever wrote them out heard, and
  nothing of how it was said.**
- **What was not listened to is reported as not listened to.**

Where a tool of the package is at hand, it gives facts about a sound, each
with its method:

- `media_file_read`: what kind of file it is, and where its header gives
  them, the durations of the file and of its sound stream, with the sample
  rate and the channels.
- `media_audio_read`: the integrated loudness of the sound it measures and
  the range of that loudness, the sample peak and the true peak, the samples
  that stand at full scale, and the first and the last sample of each
  channel. It gives how long the stretch at the head and at the tail lies
  under a level the call gives, or at exactly zero where the call gives
  none, and the stretches inside where the call gives a least length. A
  stretch given by its start and its end is measured as a sound of its own.

Neither says how a sound sounds. A measure that did not run is reported as
not measured. Without the tools these facts go unmeasured, unless something
else measured them. Where nothing did, what is said of a loudness, a peak or
a length is an impression, and is reported as one.

## What this skill does not hold

- Which effect is wanted, and what a change must leave alone:
  `media-creative-direction`.
- How a picture is composed, and how a clip is timed: `media-visual-craft`
  and `media-motion-craft`.
- What a measure means: the skill of the audio toolset says that of its
  tool.
- How a voice or a generator is worked: its marks, its voices and its
  settings belong to whoever has it.
- Whether a thing may be used. Nothing in this skill settles a right.
