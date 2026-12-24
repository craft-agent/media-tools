# How an element comes, goes and calls the eye

The entries for an element among others on the screen: how it comes on, how
it goes, how it changes in place, how it calls the eye, and how elements
move as a group. How the thing moves on its way is in
[How one thing moves](moves.md): an entry here can be given an **ease-out**
or an **overshoot** of its own.

## Coming on

- **fade in**（フェードイン）. A thing fades into view where it stands.
  - Feel: soft.
  - For: letting a thing be there without making its arrival an event.
  - Tell: nothing travels and nothing changes size. A thing that fades into
    view as it travels makes a **fade slide**.
- **fade slide**（フェードスライド、移動しながらフェードインする）. A thing
  fades into view as it travels into its place.
  - Feel: by its values.
  - For: giving an arrival a direction: the side it comes from can say where
    the thing belongs.
  - Tell: it grows more visible while it is on its way. In a **slide in**
    its opacity does not change as it travels.
- **slide in**（スライドイン）. A thing travels into its place from outside
  the frame, or from behind an edge, and its opacity does not change on the
  way.
  - Feel: by its values.
  - For: showing that a thing is brought in from somewhere, and from which
    side: a panel, a strip, a title.
  - Tell: what is seen of it is as strong at the edge as at its place. A
    thing that grows more visible on its way makes a **fade slide**.
- **pop scale**（ポップスケール、拡大しながらフェードインする）. A thing fades
  into view as it grows to its size, at its place.
  - Feel: by its values.
  - For: drawing the eye to a newcomer without leading it across the
    picture: a mark, a badge, a label.
  - Tell: a point of the thing stays fixed while its outline grows and comes
    into view. A **uniform scale** changes a size, and need not bring
    anything into view.
- **clip-path reveal**（マスクリビール、ワイプで現れる）. A thing that stands
  still is uncovered by an opening that grows over it, from an edge or from
  a point. Editors call such a sweep a wipe, and what hides the rest a mask
  or a matte.
  - Feel: by its values.
  - For: letting the eye take in the details of a thing in the order in
    which they are uncovered: a picture, a block, a bar.
  - Tell: each detail is already at its mark when the opening reaches it. In
    a **fade in** the whole surface comes into view together.
- **blur-in reveal**（ブラーイン、ぼけた状態からピントが合う）. A blurred
  thing fades into view as its edges sharpen.
  - Feel: soft.
  - For: letting a thing seem to come out of depth, or to come to mind.
  - Tell: its edges gain definition as it comes into view. A **fade in**
    alone does not change the focus.
- **unfold**（アンフォールド、折り目に沿って開く）. The parts of a folded
  thing turn apart at their creases.
  - Feel: by its values.
  - For: showing that a thing is built of panels: a map, a card, a menu.
  - Tell: the parts change their angle to one another. In a **clip-path
    reveal** the opening grows, and the parts do not turn.
- **assemble**（アセンブル、ばらばらの部品が集まる）. The pieces of a thing
  come together, and the gaps between them close until they read as one
  thing.
  - Feel: by its values.
  - For: showing that a thing is made of parts.
  - Tell: the gaps between the pieces narrow. In a **scatter** they widen.

## Going

- **fade out**（フェードアウト）. A thing fades from view where it stands.
  - Feel: soft.
  - For: letting a thing go without making its going an event.
  - Tell: nothing travels and nothing changes size. A thing that leaves
    across an edge with its opacity unchanged makes a **slide out**.
- **slide out**（スライドアウト）. A thing travels out of the frame, or behind
  an edge, and its opacity does not change on the way.
  - Feel: by its values.
  - For: showing where a thing is taken to, and that it may come back from
    there.
  - Tell: it is cut off by the edge it leaves by, and is as strong there as
    at its place. In a **fade out** the thing loses opacity without crossing
    an edge.
- **collapse**（高さか幅が縮む）. A thing closes down along its height or its
  width, leaving less of it in view.
  - Feel: by its values.
  - For: showing that a thing is shut off or put away: a panel, a screen
    that is switched off.
  - Tell: one dimension closes down while the other can stay as it was. A
    **uniform scale** keeps the proportions.
- **fold**（折りたたまれる、フォールド）. The parts of a thing turn toward one
  another at their creases.
  - Feel: by its values.
  - For: showing that a thing is put away whole, and can be opened again.
  - Tell: the parts keep their size and change their angle. In a
    **collapse** a dimension closes down with no turning. Its counterpart is
    an **unfold**.
- **scatter**（ばらばらに散る、スキャッター）. The pieces of a thing spread
  apart, until they no longer read as one thing.
  - Feel: by its values.
  - For: making an end visible: a thing that bursts, is blown away or comes
    apart.
  - Tell: the gaps between the pieces widen. In an **assemble** they
    narrow.

## Changing in place

- **crossfade**（クロスフェード）. One thing takes the place of another: the
  first fades from view while the second comes into view in the same place.
  - Feel: soft.
  - For: keeping the eye on one place through a change.
  - Tell: for part of the change, a viewer sees something of both. A **card
    flip** brings another face into view by turning.
- **card flip**（カードフリップ、裏返し）. A flat thing turns over, and shows
  its other face.
  - Feel: by its values.
  - For: showing two sides of one thing: a question and its answer, a front
    and a back.
  - Tell: the whole face turns out of view as the other comes round. In an
    **unfold** the panels change their angle to one another.

## Calling the eye

- **pulse**（パルス、脈打つように拡大縮小する）. A thing grows or shrinks for
  a moment and comes back to its size, once or over and over.
  - Feel: by its values.
  - For: drawing the eye to a thing where it stands.
  - Tell: it ends at the size it had. In a **pulse ring** a separate ring
    spreads away from the thing.
- **pulse ring**（パルスリング、広がる輪）. A ring spreads from a center that
  stays where it is, and grows fainter as it spreads.
  - Feel: by its values.
  - For: marking a place where something is live, or has just happened.
  - Tell: the ring grows fainter as its edge draws away from its center. In
    a **pulse** the thing itself changes size.
- **attention bounce**（その場で跳ねる、アテンションバウンス）. A thing lifts
  clear of its place and comes back down on it.
  - Feel: by its values.
  - For: asking to be looked at now.
  - Tell: the thing lifts and lands in the same place. A **bounce** turns
    back at a contact.
- **shake**（シェイク、小刻みな揺れ）. A thing makes quick jolts to and fro
  about its place.
  - Feel: by its values.
  - For: showing a blow that a thing takes, or a force that goes through it.
  - Tell: the jolts reverse about the same place. A **wiggle** need not have
    those sharp reversals.
- **wobble**（ぐらつき、ウォブル）. A thing rocks from side to side about a
  pivot, past its resting angle and back.
  - Feel: bouncy.
  - For: showing that a thing was set down or knocked, and finds its
    balance.
  - Tell: the thing rocks through its resting angle. In a **pendulum
    swing** the thing hangs below its pivot.
- **blink**（点滅、ブリンク）. A thing switches between showing and not
  showing.
  - Feel: sharp.
  - For: marking a thing that waits or warns: a cursor, a lamp.
  - Tell: it is there or not there, with nothing between. A **fade out**
    passes through every strength on the way.
- **highlight fade**（ハイライトフェード、強調色が徐々に消える）. A tint marks
  a thing, and fades away.
  - Feel: soft.
  - For: marking which thing has just changed.
  - Tell: the tint goes, and the thing stays. In a **fade out** the thing
    itself goes.
- **spotlight**（スポットライト、まわりを暗くする）. What is around a thing
  grows dim, and the thing stays as it was.
  - Feel: by its values.
  - For: setting one thing apart from what is around it, with the rest still
    in view.
  - Tell: the thing itself does not change. In a **pulse** the thing is
    marked by a change of its own.

## In a group

- **stagger**（スタッガー、時間差）. The members of a group do a thing, and
  not all at one time: some start before others.
  - Feel: by its values.
  - For: letting a group arrive as a group, in an order: a list, a row of
    cards, a grid.
  - Tell: a viewer can pick out starts that do not fall together. A
    **ripple** and a **wave** are staggers with a shape of their own.
- **ripple**（リップル、波紋のように広がる）. A change spreads through a group
  from one point, and reaches the nearest members first.
  - Feel: by its values.
  - For: showing a cause that sits at one point and reaches the rest: a
    touch, a drop, a signal.
  - Tell: a front spreads from the point. A **stagger** alone says only that
    the starts are offset.
- **wave**（ウェーブ、波打つ）. The members of a row lift and lower in turn,
  so that a high part travels along the row.
  - Feel: by its values.
  - For: carrying a beat along a row without moving the row itself.
  - Tell: the row stays where it is, and what travels is its high part. In a
    **ripple** the change spreads outward from a point.
- **fan out**（扇状に広がる、ファンアウト）. Things that start close together
  spread into an open group, each to a place of its own.
  - Feel: by its values.
  - For: showing that one thing is many: a deck of cards, a set of choices.
  - Tell: they end apart and still read as one group. In a **scatter** the
    pieces no longer read as one thing.
- **list slide stack**（項目が入る分だけすき間が開く）. A list gains a
  member: its slot opens while it comes into view, and the later members
  move along to make the room.
  - Feel: by its values.
  - For: keeping the later members easy to follow as room opens.
  - Tell: the spacing of the list changes while the newcomer arrives. In a
    **fade in** alone the spacing does not change.
- **list trim collapse**（項目が消えるにつれてすき間が詰まる）. A list loses
  a member: it fades while the later members move toward the space it
  leaves.
  - Feel: by its values.
  - For: keeping the later members easy to follow as room closes.
  - Tell: the slots on either side draw together as the member fades. A
    **fade out** alone leaves the spacing as it was.
- **FLIP reorder**（並べ替えに合わせて項目が移動する）. A group is put into
  another order, and the members that change places travel to their new
  ones.
  - Feel: by its values.
  - For: letting a viewer keep track of which member moved ahead of which: a
    ranking, a queue.
  - Tell: the order changes without the moving members being lost from
    sight. In a **crossfade** a member can fade into the one that takes its
    place.

## Sources

- たかゆ / TakayuStudio, 「モーションリファレンス」 (Motion Reference), a
  catalogue of named motions: <https://motion-reference.takayustudio.jp/>.
  These names of this reference are also names of entries there: fade slide
  (there "Fade + Slide"), pop scale, crossfade, card flip, pulse ring,
  attention bounce, list slide stack, list trim collapse and FLIP reorder.
  The names are all that is shared: every part of each entry is written for
  this reference.
