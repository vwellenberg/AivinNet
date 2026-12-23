import type { ObjectDirective } from "vue";

// `v-tooltip`: the full text as a native tooltip, but only where it is cut off.
//
// ⚠️ Whether it is cut off is asked when a pointer comes IN, never when the
// element is built. The answer needs a copy of the element in the document and
// two forced layouts. Asked on mount and on every update, that was one round per
// name and title on the page: Home on a phone (165 cards) spent about a third of
// its build on it, in one block without a frame, for tooltips a touch screen
// never shows. A row recycled while scrolling paid the same again.

const asked = new WeakMap<HTMLElement, string | null>();

function getElFullWidth(el: HTMLElement) {
  el.style.display = "inline-block";
  el.style.visibility = "hidden";
  document.body.appendChild(el);

  const width = el.offsetWidth;
  el.remove();

  return width;
}

function nameIfCutOff(el: HTMLElement) {
  const fullWidth = getElFullWidth(el.cloneNode(true) as HTMLElement);
  el.title = fullWidth <= el.offsetWidth ? "" : el.innerText;
  // The text it answered for: `updated` runs for changes that leave it alone too.
  asked.set(el, el.textContent);
}

function onPointerEnter(e: PointerEvent) {
  // A finger "enters" on every tap, and gets no tooltip.
  if (e.pointerType === "touch") return;
  nameIfCutOff(e.currentTarget as HTMLElement);
}

const vTooltip: ObjectDirective<HTMLElement> = {
  mounted(el) {
    el.addEventListener("pointerenter", onPointerEnter);
  },
  // The next song in the player bar, or a recycled row: the old name must not
  // stay. Only an element that was asked before costs anything here, and only
  // the one under the pointer is measured again.
  updated(el) {
    if (!asked.has(el) || asked.get(el) === el.textContent) return;
    if (el.matches(":hover")) return nameIfCutOff(el);
    el.title = "";
    asked.delete(el);
  },
  beforeUnmount(el) {
    el.removeEventListener("pointerenter", onPointerEnter);
  },
};

export default vTooltip;
