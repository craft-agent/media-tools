# Timing and spacing

A move has a length and a shape. Its length is how long it takes. Its shape
is how the distance is spread over that time. This reference holds what each
can say about the thing that moves, and when no move is the right move.

## What a move says about the thing

- **How a thing starts and stops can say how heavy it is.** Under like
  pushes, a slower start and a slower stop can make a thing read as heavier,
  and quick ones as lighter.
  - Holds when: viewers took the thing to have the weight that was meant.
- **What happens after the stop can say what a thing is made of.** A thing
  that runs past its place and settles back can read as sprung or soft. A
  thing whose loose parts arrive later than its body can read as jointed. A
  thing that stops dead can read as rigid, or as a machine. Each is right
  for something.
- **A path can say what moves the thing.** A curved path can read as a swing
  or a throw, and a straight one as guided.

## Length and shape

- **How long a move takes and how its distance is spread over that time are
  two choices.** Equal distances in equal times give one speed all the way.
  Distances that shrink toward the end slow the thing into its stop, and
  distances that grow let it gather speed. For example, a drawer slides shut
  in half a second. At one speed all the way it can read as driven by a
  motor. Quick at first and slowing into the frame, it can read as pushed by
  a hand and let go.
  - Why: a move of the right length can still feel wrong by its shape alone.
  - Holds when: frames taken at equal intervals show the distances that were
    meant, and the move, watched at its real speed, was taken as meant.
- **On a graph of position along one line against time, the steeper the
  graph, the faster the move.** A graph that flattens toward an end slows
  the move there. Where the steepness changes at once, so does the speed.
- **A sudden change of speed or of direction can read as a hit.** For
  example, a ball that meets a floor turns back from one frame to the next,
  and is meant to. A camera that does the same can read as knocked.
  - Holds when: each sudden change of speed or of direction was taken as a
    contact that was meant.

## When the change is no move

- **A move between two states can suggest a passage that never took place.**
  A cut shows the two states without that claim.
- **A change that takes no time can go unseen.** For example, a lamp on a
  panel turns from green to red between two frames, and a viewer who looks
  elsewhere can miss the moment. Something that marks it, such as a ring
  that spreads from the lamp and is gone, lets the change be seen, and
  claims no passage from the one color to the other.

## Holds, preparations and rhythm

- **A hold can give the viewer time to register an arrival.** After a thing
  arrives, a stretch in which it does not move lets it be taken in, also
  while something else goes on moving.
  - Holds when: viewers took in what the hold was to show.
- **What comes just before a move can prepare the viewer for it.** A crouch
  before a jump and a hand drawn back before a throw put the eye where the
  move begins.
  - Holds when: the preparation drew the eye to where the move began.
- **A preparation costs its own length at every repeat.** A thing that
  happens once can afford a long one. A thing that happens again and again
  pays for it each time.
- **The same timing on each of a row of things makes a rhythm.** A rhythm
  can carry structure. For example, a pause of one length after each step of
  an instruction marks where each step ends. A break in a rhythm can draw
  the eye.

## Drawn motion

- **How long a drawing is kept is part of a drawn style.** A new drawing on
  every frame allows a new pose on every frame. A drawing kept for two
  frames, or for three, gives each pose more time on screen. Animators call
  these on ones, on twos and on threes, and a passage can mix them on
  purpose.
- **Poses that are held and changes that are quick can give a drawn move its
  weight.** The same poses joined by an even glide through every frame can
  read as a cut-out being moved.
  - Holds when: stepped through frame by frame, each drawing is kept for as
    many frames as was meant, and at real speed the action was taken to have
    the weight that was meant.

## What the frames can show

- **Large steps between pictures can read as strobing.** Where a thing
  stands in a wholly new place on each frame, it can read as several things.
  A blur along its path can soften the breaks, at the cost of sharpness.

Where a tool of the package is at hand, `media_file_read` gives the two
frame rates that are read or estimated from the header of a clip, neither of
which tells how its frames are spaced. Where it decodes the clip, it counts
the frames and says whether their times fit one even spacing, to within a
tick of the file's time base. It does not look at what the frames show. How
a move feels is seen at its real speed. Without the tool the frame rate and
the spacing of the frames go unmeasured, and a finding about a stutter says
that it was seen and not measured.

## When nothing is to change

Each of these can be right, where it serves the piece:

- One speed all the way, for a thing that a motor drives.
- A dead stop, for a thing that is rigid.
- No preparation, before a small thing that happens again and again.
- A cut, where the thing itself changes at once.

## Sources

- Adobe, "Understanding the 12 principles of animation":
  <https://www.adobe.com/creativecloud/animation/discover/principles-of-animation.html>.
  The page gives the principles that Ollie Johnston and Frank Thomas set out
  in "The Illusion of Life: Disney Animation" (1981). Taken from it, as
  ideas and in other words: the preparation before an action, parts that
  keep moving after a stop, slowing into and out of a move, paths that
  curve, and that how fast a thing reacts can show its weight.
- Blender Manual, "F-Curves", the pages
  [Introduction](https://docs.blender.org/manual/en/latest/editors/graph_editor/fcurves/introduction.html)
  and
  [Properties](https://docs.blender.org/manual/en/latest/editors/graph_editor/fcurves/properties.html).
  Taken from the first: that the change of a value over time is described
  by a curve. Taken from the second: that a straight line between two keys
  keeps the value continuous, and need not keep the speed continuous.
- Edward Kurchevsky, "What is FPS? How Frames Per Second is Used in
  Animation", Animation Club School:
  <https://animationclub.school/blog/what-is-fps-or-frames-per-second/>.
  Taken from it: the names "on ones", "on twos" and "on threes".
