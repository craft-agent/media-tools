# A brief for generated audio

A brief asks for a sound from whoever has the means to generate one: a piece
of music, an effect, the sound of a place, a voice. It says what is to be
heard, in the words of the craft. The package calls no generation model:
this reference holds what to ask for, and how to check what comes back. How
the means are worked is the business of whoever works them.

## What a brief says

A brief can say any of these, where the result depends on it:

| Part         | What it says                                                 |
| ------------ | ------------------------------------------------------------ |
| Kind         | music, an effect, the sound of a place, or a voice           |
| What sounds  | the instruments or the things, each by name                  |
| What happens | how it begins, what changes in it and when, and how it ends  |
| Pace         | the tempo and the beat where it has one, or that it has none |
| Place        | near or far, dry or in a room                                |
| Length       | how long it runs, and whether it is to loop                  |
| Joins        | what it plays under, and what comes before and after it      |
| Purpose      | where it is used, and through what it is heard               |

- **What changes needs time to be heard as a change.** A brief says which
  change has to be heard, at the length it asks for.
- **Where two wishes pull apart, the brief can say in what each is to be
  heard, or which gives way.** Two words such as "calm" and "driving" can be
  answered by something between them that is neither.
- **A brief can name what sounds, where that matters.** For example, "a felt
  piano over a bowed bass, slow" can be held against what came back.
  "Wistful" alone can be answered by many sounds.
- **A brief does not depend on the controls of a tool.** The marks and the
  switches of a tool are the tool's, and belong to whoever works it. A brief
  without them can be read by a person and held against the result.
- **For a voice, the brief is the direction of the line.**
  [A spoken performance](spoken-performance.md) says what such a direction
  names.

## What must be exact

- **What must be exact is checked against what specifies it.** A tune that
  must be note for note is checked against its notes, words that must be
  exact against the script, and a length that must be exact by measuring it
  against the length that was asked for.
  - Why: a tune, a word and a length can come back almost right, and almost
    right is wrong for a name.
  - Holds when: each exact requirement was compared with what specifies it,
    and reported as met, as different, or as not checked.

## Checking what came back

- **The listening covers the sound as a whole, what the brief asks for, and
  faults the brief does not name.** For example: a hit that nobody asked
  for, something like a voice in a piece of music, a close that is cut off,
  a hiss, and a stretch of nothing at the head or at the tail.
  - Why: a sound can match the whole impression of its brief, and fail in
    one part or at one moment.
  - Holds when: for each part of the brief, the finding says what matched,
    what differed, and what was not checked.
- **Where a brief says what a sound joins or plays under, the sound is heard
  there.** A sound heard alone does not show how it fits.
- **A loop is played across its seam.** A sound can be right from its first
  moment to its last, and break where the last meets the first: in its
  level, in its pace or in its color.

Where a tool of the package is at hand, and the header gives them,
`media_file_read` gives the durations of what came back, with its sample
rate and its channels. `media_audio_read` gives its loudness, its peaks, the
samples that stand at full scale, how long the stretch at its head and at
its tail lies under a level the call gives, and the first and the last
sample of each channel. Samples at full scale do not show that a sound
clips, and a small step between the last sample and the first does not show
that a loop is seamless. None of this says what the sound is. Without the
tools these go unmeasured. A brief is not a sound, and nothing of how the
sound sounds is said from the brief.

## When nothing is to change

- A sound that does what its brief asked is found to do so. That another
  sound might differ is no finding.
- A choice that the brief left open is no fault merely because another
  choice was possible.
