import { globSync, readFileSync } from "node:fs";
import { flushPromises, mount } from "@vue/test-utils";
import { parse } from "@vue/compiler-sfc";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { cssOf } from "./compiledCss";

import AlbumDiscBar from "@/components/AlbumView/AlbumDiscBar.vue";
import FolderItem from "@/components/FolderView/FolderItem.vue";
import FolderTitle from "@/components/nav/Titles/Folder.vue";
import Profile from "@/components/modals/settings/Profile.vue";
import List from "@/components/SettingsView/Components/List.vue";
import Select from "@/components/SettingsView/Components/Select.vue";
import Switch from "@/components/SettingsView/Components/Switch.vue";
import HeartSvg from "@/components/shared/HeartSvg.vue";
import Input from "@/components/shared/Input.vue";
import TrackDuration from "@/components/shared/SongItem/TrackDuration.vue";

vi.mock("@/stores/auth", () => ({
  default: () => ({ user: { username: "alice", roles: [], image: "" }, getLoggedInUser: vi.fn() }),
}));
vi.mock("@/router", () => ({ router: {}, Routes: { folder: "FolderView" } }));
vi.mock("vue-router", () => ({
  useRoute: () => ({ params: {}, query: {} }),
  useRouter: () => ({ push: vi.fn() }),
}));

// ---------------------------------------------------------------------------
// A THING YOU CLICK IS A CONTROL — NOT A DIV WITH A HANDLER (#137).
//
// A `<div @click>` does not exist for the keyboard: no tab stop, no Enter or
// Space, no name for a screen reader — and the app's focus ring hangs off the
// `button` selector (Global/basic.scss), so it cannot appear either.
//
// ⚠️ The census in the issue counted with a line-based grep and therefore MISSED
// the worst case: `Select.vue` writes its handler on its own line, so every
// segmented setting — the most common control in the settings panel — was
// invisible to that count. Parsed properly it was 26 places in 22 files, not 19
// in 15. This test parses the opening tag across lines.
//
// Three lists, and the difference between them is the point:
//
//   REGIONS   a box around real controls, or a backdrop whose job IS the click.
//             Legitimate; a <button> there would nest controls.
//   TODO      genuine controls that still need converting, each with the reason
//             it was not mechanical. Shrinks; may never grow.
//   (neither) fails the test.
// ---------------------------------------------------------------------------

const INTERACTIVE = new Set(["button", "a", "input", "select", "textarea", "label", "summary"]);

/** HTML elements. A component tag (`<Switch @click>`) binds to that component's
 *  own root, and whether THAT is a control is checked where the component lives. */
const HTML = new Set([
  "div", "span", "li", "ul", "ol", "p", "section", "article", "header", "footer", "nav", "aside", "main",
  "form", "table", "tr", "td", "th", "tbody", "thead", "img", "svg", "h1", "h2", "h3", "h4", "h5", "h6",
  "figure", "pre", "code", "small", "strong", "em", "b", "i", "dl", "dt", "dd", "canvas", "video", "audio",
  "details", "dialog", "blockquote",
]);

/** A box around controls, or a surface whose click is the whole point. */
const REGIONS: Record<string, string> = {
  "components/modal.vue": "the backdrop closes the modal; the dialog has its own close button",
  "components/DeviceSync/GestureOverlay.vue": "a full-surface gesture layer — the real button sits inside it",
  "components/modals/ChipInput.vue": "the field area focuses the input inside it",
  "components/SettingsView/Group.vue": "the settings row wraps the real control; clicking the label is a convenience",
  "components/RightSideBar/SearchInput.vue": "the box around the search input routes to the search page, and a tap on the pill focuses the input inside it",
  "components/shared/AlbumCard.vue": "an event stopper inside the card, so the artist line does not open the album",
  "components/shared/ArtistName.vue": "an event stopper around router links",
  "components/shared/SongItem/TrackTitle.vue": "the track row itself is the control; these repeat its action",
  "components/Online/OnlineRow.vue": "the row repeats what the real button in it (its title) does",
  "components/Radio/StationCard.vue": "the card repeats what the real button in it (its play disc) does",
  "components/Radio/StationRow.vue": "the row repeats what the real button in it (play) does",
  "components/WeeklyPlaylist/MissingRow.vue": "as in OnlineRow.vue: the title is the real button; without consent there is none and the click does nothing",
  "components/QuickPlay.vue": "the backdrop closes the box (as components/modal.vue); the rows inside are real buttons",
  "components/ShortcutsHelp.vue": "the backdrop closes the overlay (as components/QuickPlay.vue); the close button inside is the real control",
  "components/RewindStory/slides/MinutesSlide.vue": "a picture of the year's 365 days: a tap or hover names the day under the finger; the numbers button beside it is the way for keyboards and readers",
  "components/Stats/ListeningCalendar.vue": "a picture of the last year, as in the Rewind story: a tap or hover names the day under the finger; readers get the summary on the picture and the biggest day in the caption",
  "components/HomeView/RadioDial.vue": "the radio housing opens and closes on a click (user, 2026-11-15); the toggle <button> in it is the control for keyboards and readers",
  "components/shared/FairyLights.vue": "Christmas decoration, aria-hidden: a tap pops a light for fun and does nothing else, so there is nothing for keyboards and readers to reach",
};

/** Genuine controls still to convert — with why each was not mechanical. */
// Empty since the context menu got the menu pattern (#137). Kept, because the
// next gap needs somewhere to be written down with its reason.
const TODO: Record<string, string> = {};

/**
 * A COMPOSED control: an element that is not a <button> for a reason — a drag
 * source (a dragged <button> does not start a drag in Firefox), a menu item that
 * contains its submenu — and therefore spells out what a button gives for free.
 * All three, or it is not a control: a role without a tab stop cannot be
 * reached, and a tab stop without keys does nothing once reached.
 */
const WIDGET_ROLE = /^(button|menuitem|menuitemcheckbox|menuitemradio|option|switch|tab|checkbox|radio|link|treeitem)$/;

const isDirective = (prop: any, name: string, arg: string) => prop.name === name && prop.arg?.content === arg;

function isComposedControl(props: any[]): boolean {
  const role = props.find(p => p.type === 6 && p.name === "role")?.value?.content;
  const tabbable = props.some(p => (p.type === 6 && p.name === "tabindex") || isDirective(p, "bind", "tabindex"));
  return WIDGET_ROLE.test(role ?? "") && tabbable && props.some(p => isDirective(p, "on", "keydown"));
}

/** Non-interactive HTML elements carrying a click handler. */
function clickable(source: string): string[] {
  const found: string[] = [];
  const walk = (node: any) => {
    const name = node.tag?.toLowerCase();
    if (node.type === 1 && HTML.has(name) && !INTERACTIVE.has(name)) {
      if (node.props.some((p: any) => isDirective(p, "on", "click")) && !isComposedControl(node.props)) found.push(name);
    }
    node.children?.forEach(walk);
  };
  const ast = parse(source).descriptor.template?.ast;
  if (ast) walk(ast);
  return found;
}

const OFFENDERS = new Map<string, string[]>();
for (const file of globSync("src/**/*.vue")) {
  const rel = file.replace(/\\/g, "/").replace(/^src\//, "");
  if (!rel.includes("__tests__/")) OFFENDERS.set(rel, clickable(readFileSync(file, "utf-8")));
}

beforeEach(() => setActivePinia(createPinia()));

describe("clickable elements", () => {
  it("are real controls, unless listed as a region or as a tracked gap", () => {
    expect(OFFENDERS.size).toBeGreaterThan(150);
    const unlisted = [...OFFENDERS]
      .filter(([rel, tags]) => tags.length && !(rel in REGIONS) && !(rel in TODO))
      .map(([rel, tags]) => `${rel}: <${tags.join(">, <")}> with @click`);
    expect(unlisted).toEqual([]);
  });

  it("keeps both lists honest — an entry whose file is clean must go", () => {
    const stale = [...Object.keys(REGIONS), ...Object.keys(TODO)].filter(rel => !OFFENDERS.get(rel)?.length);
    expect(stale).toEqual([]);
  });

  it("recognises a composed control only with all three parts", () => {
    // The census would go silently green if this predicate broke, so it is
    // checked on its own (testing.md: a source-scanning test guards its input).
    const found = (attrs: string) => clickable(`<template><div @click="x" ${attrs}></div></template>`);
    expect(found('role="button" tabindex="0" @keydown.enter="x"')).toEqual([]);
    expect(found('role="button" @keydown.enter="x"')).toEqual(["div"]);
    expect(found('tabindex="0" @keydown.enter="x"')).toEqual(["div"]);
    expect(found('role="button" tabindex="0"')).toEqual(["div"]);
    expect(found('role="presentation" tabindex="0" @keydown="x"')).toEqual(["div"]);
  });

  it("gives the settings controls a role and a state", () => {
    const sw = mount(Switch, { props: { state: true } }).find("button");
    expect(sw.attributes("role")).toBe("switch");
    expect(sw.attributes("aria-checked")).toBe("true");
    expect(mount(Switch, { props: { state: false } }).find("button").attributes("aria-checked")).toBe("false");

    const select = mount(Select, {
      props: {
        options: [
          { title: "One", value: "1" },
          { title: "Two", value: "2" },
        ],
        source: () => "2",
        setterFn: () => {},
      },
    });
    expect(select.findAll("button").map(b => b.attributes("aria-pressed"))).toEqual(["false", "true"]);
  });

  it("names the icon-only controls it converted", async () => {
    const list = mount(List, { props: { icon: "folder", items: [{ title: "/music", action: () => {} }] } });
    expect(list.find("button").attributes("aria-label")).toBe("Remove /music");

    const input = mount(Input, { props: { type: "password" } });
    const eye = input.find("button");
    expect(eye.attributes("aria-label")).toBe("Show password");
    await eye.trigger("click");
    expect(eye.attributes("aria-label")).toBe("Hide password");

    const title = mount(FolderTitle, { shallow: true });
    expect(title.find("#folder-nav-title button").attributes("aria-label")).toBe("Go to the top folder");

    const profile = mount(Profile, { global: { stubs: { Avatar: true, Input: true }, directives: { "auto-animate": {} } } });
    expect(profile.find("button.avatar-wrap").attributes("aria-label")).toBe("Change profile picture");
  });

  it("shows a control that hides until hover when the keyboard focuses it", () => {
    // `opacity: 0` plus a tab stop is a trap: focus lands on something nobody
    // can see. Both converted cases answer `:focus-visible`.
    const focused = (file: string, control: string) =>
      cssOf(file).rules.filter(r => r.selector.endsWith(`${control}:focus-visible`) && r.declarations.opacity === "1");
    expect(focused("src/components/AlbumView/AlbumDiscBar.vue", ".play")).not.toEqual([]);
    expect(focused("src/components/shared/Input.vue", ".showpass")).not.toEqual([]);
    const bar = mount(AlbumDiscBar, {
      props: { album_disc: { is_album_disc_number: true, album_page_disc_number: 1 } as any },
    });
    expect(bar.find("button.play").exists()).toBe(true);
  });

  it("keeps the folder picker inside the picker (#137)", async () => {
    // Inside the router-link, Enter reached the <a> instead of the row's click
    // handler: the keyboard LEFT the dialog for the folder page. And the tick
    // was a hover-only <div>. Picker rows are two real buttons now, and no link.
    const picker = mount(FolderItem, {
      props: { folder: { name: "Rock", path: "/music/Rock", trackcount: 3 } as any },
      global: { directives: { "auto-animate": {} }, stubs: { RouterLink: { template: "<a><slot /></a>" } } },
    });
    expect(picker.find("a").exists()).toBe(false);

    await picker.find("button.f-open").trigger("click");
    expect(picker.emitted("navigate")).toHaveLength(1);

    const tick = picker.find("button.check");
    expect(tick.attributes("aria-pressed")).toBe("false");
    await tick.trigger("click");
    expect(picker.emitted("check")).toHaveLength(1);

    // The tick shows on focus, not just on hover — or it is an invisible tab stop.
    expect(tick.find("*").exists()).toBe(false);
    await tick.trigger("focus");
    expect(tick.find("*").exists()).toBe(true);

    // And nothing takes the focus ring of either button away again.
    const hidden = cssOf("src/components/FolderView/FolderItem.vue").rules.filter(
      r => /^(none|0)\b/.test(r.declarations.outline ?? r.declarations["outline-width"] ?? "")
    );
    expect(hidden.map(r => r.selector)).toEqual([]);
  });

  it("does not put a control inside a control", async () => {
    // HeartSvg IS a button; the row used to wrap it in a click-catching div.
    const row = mount(TrackDuration, {
      props: { duration: 61, trackhash: "t1", rating: null, is_fav: false, highlightFavoriteTracks: true },
      global: { stubs: { TrackRating: true } },
    });
    expect(row.findComponent(HeartSvg).props("no_emit")).toBeFalsy();

    await row.find(".heart-icon").trigger("click");
    await flushPromises();
    expect(row.emitted("toggleFav")).toBeUndefined();

    await row.find(".heart-icon button").trigger("click");
    expect(row.emitted("toggleFav")).toHaveLength(1);
  });
});
