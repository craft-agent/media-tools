# An interface in a film

The entries for an interface that a film shows or draws: in a tour of a
product, a demonstration, an advertisement. The motions of a real interface,
what sets them off and how they are built belong to webui-motion, a skill of
the web-ui-tools package. This reference holds the means by which a film
shows an interface, and the motions of an interface that a film draws for
itself. Where both references name a motion, they use the same name.

The view can close in on part of a screen by a **punch-in**, a **zoom** or a
**push-in**, and a cut from someone at a device to what its screen shows is
a **cutaway**.

## Showing an interface

- **cursor move**（カーソルの移動）. The pointer travels across the interface.
  - Feel: by its values.
  - For: leading the eye to a part of the screen.
  - Tell: the pointer changes place. A **button press** can change the
    control while the pointer stays put.
- **click ripple**（クリックリップル、クリックを示す円が広がる）. A ring or a
  disc spreads out to mark a press, and goes.
  - Feel: by its values.
  - For: making a press visible.
  - Tell: the mark spreads from a press, with or without a pointer in view.
    Where a ring fades as it spreads, it is a **pulse ring** that marks a
    press.
- **button press**（ボタンの押し込み）. A control takes on a pressed look
  under a press, and its own look again after it: it can shrink a little,
  sink or darken. Where it shrinks and returns, the change is a **pulse**.
  - Feel: by its values.
  - For: making clear which control was used.
  - Tell: the control itself takes on a pressed look. A **click ripple**
    spreads away from the press, and both can be seen together.
- **page scroll**（ページスクロール）. The page moves through its own frame,
  as when a reader scrolls it.
  - Feel: by its values.
  - For: showing how much there is on a page, and going to a part of it.
  - Tell: the page moves through its frame. A **pan** or a **tilt** turns
    the view itself, and the page can scroll while it turns.

## What an interface does

- **switch**（スイッチ、トグル）. The handle of a switch travels to its other
  position. Where the track shows the handle's route, the handle follows a
  **motion path**.
  - Feel: by its values.
  - For: showing a setting go on or off.
  - Tell: what travels is the handle. In a **check draw** what grows is the
    line of a mark.
- **check draw**（チェックマークの描画）. A check mark comes into view along
  the line of the mark. It is an **svg stroke draw** of one mark.
  - Feel: by its values.
  - For: showing a thing being chosen, or done.
  - Tell: what grows is the line of the check. In a **switch** what travels
    is the handle, whether or not a mark is drawn too.
- **toast**（トースト、トースト通知）. A notice comes on over the picture,
  stays, and goes. It can come by a **slide in** and go by a **slide out**.
  - Feel: by its values.
  - For: telling of a thing that has happened, without stopping what goes
    on.
  - Tell: the notice has an entrance and an exit, over a picture that
    carries on. A **slide in** names only an entrance.
- **badge pop**（数を示すバッジがふくらむ）. The badge swells and returns to
  its size as its count changes.
  - Feel: by its values.
  - For: bringing the eye back to the badge.
  - Tell: the swell comes with a change of the count. It is a **pulse** that
    marks that change.
- **typing indicator**（入力中インジケーター）. In a chat, the high point
  passes along a row of dots while someone writes.
  - Feel: by its values.
  - For: keeping a pause in the exchange from reading as silence.
  - Tell: it is a **wave** that shows that someone is writing. A **spinner**
    shows a wait without saying that.
- **progress bar**（プログレスバー）. The length of the fill of a track
  changes with the share of a task that is done. Where the fill uncovers a
  strip that stands still, it reads as a **clip-path reveal**.
  - Feel: by its values.
  - For: making the approach to the end plain.
  - Tell: the fill shows a share by its length. A **spinner** shows a wait,
    and gives no share.
- **indeterminate progress bar**（不確定プログレスバー、進捗を示さず流れる帯）.
  A band travels along a track, and starts over.
  - Feel: by its values.
  - For: showing that work is still under way.
  - Tell: the moving edge does not mark a value. On a **progress bar** the
    end of the fill shows how far the task has come.
- **spinner**（スピナー）. A mark turns on the spot while the screen is busy:
  a broken ring, a wheel of strokes. When it turns all the way round, it
  makes a **spin**.
  - Feel: by its values.
  - For: showing that work goes on.
  - Tell: the turn stands for a wait, and gives no share. A **spin** need
    not stand for waiting.
- **skeleton shimmer**（読み込み中の仮表示に光が走る）. A gleam travels over
  shapes that stand in for missing content.
  - Feel: by its values.
  - For: showing where content will be, while it loads.
  - Tell: the gleam crosses a place kept for content not yet seen. It is a
    **light sweep** over that place.
- **error shake**（エラーで横に揺れる）. A field jolts sideways to and fro to
  mark a refusal. It is a **shake** that marks one.
  - Feel: by its values.
  - For: making a refusal plain without words.
  - Tell: the jolts go sideways, and come with a refusal. A **shake** can go
    any way, for any cause.

## Sources

- たかゆ / TakayuStudio, 「モーションリファレンス」 (Motion Reference), a
  catalogue of named motions: <https://motion-reference.takayustudio.jp/>.
  These names of this reference are also names of entries there: click
  ripple, button press, check draw, toast, badge pop, typing indicator,
  skeleton shimmer and error shake. The names are all that is shared: every
  part of each entry is written for this reference.
