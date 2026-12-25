import { createPopper, Instance, VirtualElement } from "@popperjs/core";
import { defineStore } from "pinia";
import { ContextSrc } from "../enums";
import { Option } from "../interfaces";

function generateGetBoundingClientRect(x = 0, y = 0) {
  return () => ({
    width: 0,
    height: 0,
    top: y,
    right: x,
    bottom: y,
    left: x,
  });
}

// Lives exactly as long as the menu is open. A Popper instance listens to the
// window until it is destroyed: left running, it laid the closed, invisible menu
// out again on every resize, at the old tap. After a turn from landscape to
// portrait that spot is beyond the right edge, the browser widened the page for
// it, and the whole app could be dragged up from under the player bar.
let popper: Instance | null = null;

function dropPopper() {
  popper?.destroy();
  popper = null;
}

export default defineStore("context-menu", {
  state: () => ({
    visible: false,
    options: {} as Option[],
    src: <null | ContextSrc>"",
    elem: <HTMLElement | null>null,
  }),
  actions: {
    showContextMenu(
      e: MouseEvent,
      getContextOptions: () => Promise<Option[]> | Option[],
      src: ContextSrc
    ) {
      if (this.visible) {
        this.hideContextMenu();
        return;
      }

      if (this.elem === null) {
        this.elem = document.getElementById("context-menu");
      }

      // ⚠️ A click the KEYBOARD produced (Enter/Space on a button) carries no
      // pointer position: x and y are 0, so the menu opened in the top-left
      // corner of the window, far from the control that opened it. Anchor it
      // under that control instead (#137).
      //
      // Keyed on the coordinates, NOT on `detail === 0`: a mouse `contextmenu`
      // event reports detail 0 as well, and that first version pinned every
      // right-click menu to the row's left edge — measured 303px against a
      // pointer at 700.
      let { x, y } = e;
      const source = (e.currentTarget ?? e.target) as Element | null;
      if (x === 0 && y === 0 && source instanceof Element) {
        const box = source.getBoundingClientRect();
        x = box.left;
        y = box.bottom;
      }

      const virtualElement = {
        getBoundingClientRect: generateGetBoundingClientRect(x, y),
      } as VirtualElement;

      // Promise.resolve so plain-array getters work too — a sync getter used
      // to throw (".then is not a function") and silently show an empty menu.
      Promise.resolve(getContextOptions())
        .then((options) => {
          this.options = options;
        })
        .then(() => {
          dropPopper();
          popper = createPopper(virtualElement, this.elem as HTMLElement, {
            placement: "right-start",
            // Popper's default is `absolute`, which overrides the menu's own CSS and
            // makes it part of the page's scroll area. `fixed` never is.
            strategy: "fixed",
            modifiers: [
              // top/left instead of a transform: a transformed ancestor becomes
              // the containing block of `position: fixed`, and the submenus are
              // fixed so the phone's scrolling menu cannot clip them.
              {
                name: "computeStyles",
                options: { gpuAcceleration: false },
              },
              {
                name: "flip",
                options: {
                  fallbackPlacements: ["left-start"],
                },
              },
              // A phone menu is 280px wide: on a 360px screen neither side of a
              // tap has that much room, and without `altAxis` the menu ran up
              // to 40px off the right edge. Shift it back inside, with the same
              // 8px of air the vertical axis gets.
              {
                name: "preventOverflow",
                options: { altAxis: true, padding: 8 },
              },
            ],
            onFirstUpdate: () => {
              this.visible = true;
              this.src = src;
            },
          });
        });
    },
    hideContextMenu() {
      this.visible = false;
      this.src = null;
      this.options = [];
      // Before the scale(0): destroying clears the inline styles Popper has set.
      dropPopper();
      this.elem ? (this.elem.style.transform = "scale(0)") : null;
    },
  },
});
