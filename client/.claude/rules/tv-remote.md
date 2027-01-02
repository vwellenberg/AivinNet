---
paths:
  - "src/App.vue"
  - "src/helpers/useTvRemote.ts"
  - "src/helpers/useKeyboard.ts"
  - "src/utils/spatialFocus.ts"
  - "src/utils/tvMode.ts"
  - "src/assets/scss/Global/tv-remote.scss"
  - "src/components/shared/SongItem.vue"
---

# TV remote

The directional pad searches inside the current area first: content, top bar,
left sidebar, player or right sidebar. The content's left edge goes to the
sidebar (bottom navigation on phones), and its right edge goes to Play/Pause.
Left in the sidebar goes to Play/Pause too: from a song row, Left twice is the
short way, because Right passes the row's own buttons first.
Up from the player or Right from the sidebar returns to the last usable
content focus. An open overlay owns navigation until it closes.

**A button that lies on a card or a sidebar entry is skipped** (`withoutNested`):
the card stands for it, or every card would cost two presses. What only such a
button can do must also be possible on the page the card opens. In a dialog and in
a song row everything is reachable.

Use a visible, enabled native button, link or input for new actions. A custom
control needs a focusable role, a click action and an accessible name. For
components with their own arrow or Enter handling, prevent the default on the
keys they own before the event reaches the window. Reveal hover-only row
controls on `:focus-within` in TV mode as well.

**Nothing may need Esc or Tab.** A remote has the pad, OK and Back. A component that
answers all four arrows gets its way out in `onCapture`: Left closes the context
menu, Up and Down leave the rating stars and the radio dial, and the Rewind story
keeps only Left and Right. An open list (`DropDown`) is an overlay and closes
sideways. Grips that reorder with Up and Down are skipped, so reordering is not
offered here, and neither is the action on a toast.

Virtual scrollers reuse DOM nodes, and deal them anew when the next page of a
list arrives: the focused node then holds another track, or is gone and the focus
fell to the body. `data-tv-track` (hash and position) says which track had it, and
the next key goes on from there. ⚠️ It also moves its nodes about 300ms after
**every** scroll, and a moved node loses the focus: pressed quickly all looked
right, at a human pace the frame vanished after each step. An observer on the list
puts it back. Measure targets on keydown. The focus ring uses an outline
and instant scrolling respects the existing `scroll-padding` on scrollers.
