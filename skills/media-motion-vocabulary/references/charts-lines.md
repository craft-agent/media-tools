# Charts, numbers and drawn lines

The entries for a number that changes, a chart that builds or takes on new
data, and a line that draws itself. How a mark of a chart moves on its way
is in [How one thing moves](moves.md), and how a group of marks comes on is
in [How an element comes, goes and calls the eye](elements.md).

## Numbers

- **count-up**（カウントアップ）. A number rises through a series of values.
  - Feel: by its values.
  - For: letting a viewer feel the size of an amount as it is reached.
  - Tell: the values rise. In a **countdown** they fall, toward a mark or
    an event.
- **countdown**（カウントダウン）. A number falls through a series of values,
  toward a mark or an event.
  - Feel: by its values.
  - For: making a viewer wait for a moment that is known to come.
  - Tell: the values fall, and a mark or an event waits at their end. In a
    **count-up** they rise.
- **number ticker**（数字のロール、桁ごとに数字がスライドして変わる）. One
  numeral slides out of a column of a figure, and another slides in. A
  number ticker can show a **count-up**, a **countdown**, or a jump from one
  value to another.
  - Feel: by its values.
  - For: giving a change of a score, a price or a time a visible beat.
  - Tell: the numerals slide in their columns. On a **split-flap** a half
    turns at the seam.

## Charts

- **staggered bar chart**（棒グラフが時間差で伸びる）. Each bar of a chart
  lengthens from the baseline until it stands at its value, and the bars do
  not all start together. It is a **stagger** of bars.
  - Feel: by its values.
  - For: giving the eye time to take in the values.
  - Tell: one end stays at the baseline as the bar grows. In a **chart
    update** a bar sets out from the value it had.
- **chart draw**（折れ線が描かれる）. A chart's line grows along its course,
  and more of what is plotted comes into view. It is an **svg stroke draw**
  of a line that stands for values.
  - Feel: by its values.
  - For: letting a trend emerge a little at a time.
  - Tell: what comes into view is a course of values. An **svg stroke draw**
    can draw any line.
- **donut segment draw**（ドーナツグラフの描画）. The arcs of a donut chart
  grow round the ring, and each shows its share. A pie chart can fill the
  same way.
  - Feel: by its values.
  - For: letting a viewer see the shares add up to the whole.
  - Tell: arcs grow along the ring, and the ring is divided where one share
    meets the next. A **gauge** shows one reading, by a needle.
- **chart update**（グラフの更新）. A chart takes on new data, and the marks
  already in view travel from the values they showed to the new ones.
  - Feel: by its values.
  - For: letting a viewer see what rose and what fell.
  - Tell: a viewer can follow a mark from the value it showed to the one it
    shows now. In a **bar chart race** the bars change rank as well as
    value.
- **bar chart race**（バーチャートレース）. The bars of a ranking change
  their lengths and their places as time runs.
  - Feel: by its values.
  - For: showing how an order came about.
  - Tell: both the values and the order change. A **FLIP reorder** carries
    marks to new places, and need not change their values.
- **gauge**（メーターの針が振れる）. A needle swings across the marks of a
  scale as the reading changes.
  - Feel: by its values.
  - For: letting the viewer see where a reading sits in its range.
  - Tell: the place of the needle on the scale is the reading. A **turn**
    need not point to a reading.

## Drawn lines

- **svg stroke draw**（線が描かれていく、線画の描画）. More of each stroke of
  a drawing comes into view along its own course. Letters drawn this way
  make a **write-on**, and a chart's line a **chart draw**.
  - Feel: by its values.
  - For: leading the eye from one part of a drawing to another, as the
    leader of a callout does.
  - Tell: the growth follows the course of the stroke. In a **clip-path
    reveal** an opening uncovers an area, whatever lines lie in it.
- **svg path morph**（パスモーフ、形が別の形に変わる）. A drawn shape turns
  into another. It is the **morph** of a drawn shape.
  - Feel: by its values.
  - For: saying that one thing becomes another, or is the same thing in
    another form.
  - Tell: the edges themselves change shape and place. In a **crossfade**
    one shape fades as the other comes into view.
- **marching ants**（流れる破線、点線が流れる）. The dots or dashes of an
  outline run round it one behind another, as on the outline of a
  selection.
  - Feel: by its values.
  - For: marking a line as live: a selection, a route in use.
  - Tell: the pattern runs, and the outline holds its shape. In an **svg
    stroke draw** more of the line comes into view.

## Sources

- Flourish, "Make a bar chart race without coding":
  <https://flourish.studio/visualisations/bar-chart-race/>. Taken from it:
  the name, and that the bars of a ranking grow and shrink as time runs.
- GIMP Documentation, "Glossary":
  <https://docs.gimp.org/3.2/en/glossary.html>. Taken from it: the name
  marching ants, for the animated dotted line round a selection.
- たかゆ / TakayuStudio, 「モーションリファレンス」 (Motion Reference), a
  catalogue of named motions: <https://motion-reference.takayustudio.jp/>.
  These names of this reference are also names of entries there: count-up,
  number ticker, staggered bar chart, chart draw, donut segment draw, svg
  stroke draw and svg path morph. The names are all that is shared.

Every part of each entry is written for this reference.
