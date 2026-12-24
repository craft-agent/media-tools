# A game's screen

The entries for what a game shows while it is played: what warns of an
attack, what a hit does, and what the counters and bars of its screen do. A
game's figures can have a **walk cycle** or an **idle animation**, and a
jolt of the whole view is a **camera shake**. The entries here are the
motions that games have of their own.

## Around a hit

- **telegraph**（予兆、攻撃予告）. A change warns that an attack is coming: a
  figure winds up, a glow comes on or a mark appears.
  - Feel: by its values.
  - For: giving a player time to answer.
  - Tell: a telegraph names the warning. An **anticipation** names the move
    that prepares the attack, and a wind-up can be both.
- **hitstop**（ヒットストップ）. At a hit the action catches for an instant,
  and goes on.
  - Feel: by its values.
  - For: making a hit felt as a blow.
  - Tell: the **hold** lands on the hit. A **freeze frame** holds the whole
    picture, and a hitstop can leave part of it moving.
- **hit flash**（ヒットフラッシュ、ダメージフラッシュ）. The struck thing
  flashes a different color or brightness.
  - Feel: by its values.
  - For: showing which thing was hit.
  - Tell: the change marks what was hit. It can be a **flash** where it
    brightens, and an **impact frame** where the drawing changes too.
- **knockback**（ノックバック）. The blow sends the struck thing out of its
  place.
  - Feel: by its values.
  - For: showing the force of a hit, and the way it went.
  - Tell: the blow carries the thing away from where it was. A **shake**
    jolts to and fro about a place.
- **damage number**（ダメージ数字、ダメージ表示）. A number comes into view
  as damage is dealt, and goes. It can drift or fade.
  - Feel: by its values.
  - For: showing how much damage was done.
  - Tell: a figure comes on to report the damage. In a **number ticker**
    digits slide into and out of their places.
- **damage vignette**（ダメージで画面の縁が染まる）. The rim of the frame
  takes on a tint when the player takes damage.
  - Feel: by its values.
  - For: making damage plain even when its source is out of view.
  - Tell: the color is deepest at the rim of the frame. It can also be a
    **flash**, where the rim brightens in one burst.

## Counters and bars

- **delayed health bar**（遅れて減るゲージ）. A health bar drops, and a trace
  of its old level lingers and catches up.
  - Feel: by its values.
  - For: showing how much was just lost.
  - Tell: the trace shows a level the bar has already left. A **progress
    bar** shows how far a task has come.
- **radial cooldown**（待ち時間に合わせて円弧の長さが変わる）. An edge sweeps
  round a center as a wait runs down, over an icon or along a ring.
  - Feel: by its values.
  - For: showing how long it is until a thing can be done again.
  - Tell: the angle shows how much of the wait has passed, or is left. A
    **progress bar** shows a share by its length.
- **combo counter**（コンボカウンター、コンボ数）. The count of the hits of a
  chain rises on the screen as the hits land.
  - Feel: by its values.
  - For: making the hits read as one chain.
  - Tell: the rises mark hits of the chain. A **count-up** can show those
    rises, and need not mark hits.
- **fly to counter**（カウンターへ飛んでいく）. A mark for a pickup or a reward
  travels across the picture to its counter.
  - Feel: by its values.
  - For: tying what was won to the count of it.
  - Tell: the counter is where the mark is going. A **particle burst**
    spreads from where it starts, and can lead into that travel.

## Sources

- Infil, The Fighting Game Glossary, "Hitstop":
  <https://glossary.infil.net/?t=Hitstop>. Taken from it: the name, and
  that the game pauses for an instant when an attack hits.
- Epic Games, Fortnite documentation, "knockback":
  <https://dev.epicgames.com/documentation/fortnite/knockback?lang=en-US>.
  Taken from it: the name, for the force of a hit or how far back it throws
  the player.
- Mike Stout, "Enemy Attacks and Telegraphing", Game Developer:
  <https://www.gamedeveloper.com/design/enemy-attacks-and-telegraphing>, and
  Alex Kubodera, "Designing for Difficulty: Readability in ARPGs", Game
  Developer:
  <https://www.gamedeveloper.com/game-platforms/designing-for-difficulty-readability-in-arpgs>.
  Taken from them: the term telegraphing, the wind-up before an attack, and
  gestures, color coding and sound cues as warnings.
- Dawnosaur, "7 Game Feel Tricks to Improve Your Game":
  <https://dawnosaur.substack.com/p/7-game-feel-tricks-to-improve-your>.
  Taken from it: the name hit flash, and the example of a sprite flashing
  white or red for a fraction of a second.
- Phaser, "Radial Cooldowns with Arc Shapes":
  <https://phaser.io/oss/examples/v4.3.0/game%20objects/shapes/view/arc-radial-cooldown>.
  Taken from it: the name radial cooldown.
- たかゆ / TakayuStudio, 「モーションリファレンス」 (Motion Reference), a
  catalogue of named motions: <https://motion-reference.takayustudio.jp/>.
  The name combo counter is also the name of an entry there. The name is all
  that is shared.

Every part of each entry is written for this reference.
