// Every context-menu label, measured against the column it has to fit in.
//
// This is the second time the same defect shipped, from the same cause. The
// menus name their subject since #549 ("Play next" meant the track in one menu
// and the whole album in the one right-click above it), and naming the subject
// makes labels long: #549 itself cut "Add playlist to queue", and #561 shipped
// "Download tracks sepa…". Both times the ellipsis ate the one word that told
// two entries apart, and both times it took a screenshot to notice.
//
// Nothing in the source shows it. The label column takes the row's leftover
// width, the menu is 14rem, and whether a given string fits depends on the
// glyph widths of Space Grotesk. Only a browser knows.
//
// ⚠️ Measured with canvas `measureText`, NOT with `scrollWidth`: on a flex item
// that is already clamped, scrollWidth reports the clamped width, so a
// truncated label measures as though it fit.
//
// Env: TOKEN (required, JWT cookie value) · BASE (default http://localhost:1970)
// Exit: 0 clean · 1 a label is cut · 2 harness error (a menu could not be opened)
let chromium;
try {
    ({ chromium } = require("playwright"));
} catch (error) {
    console.error(`HARNESS: playwright is not resolvable (${error.message}) — set NODE_PATH`);
    process.exit(2);
}
// Click a card that is on screen, not the first one in the DOM (onscreen.js says why).
const { onScreen } = require("./onscreen");
// An opening menu is scaled, and a scaled box is a narrower one: measure at rest.
const { settle, trackRequests } = require("./settle");

/**
 * Every context menu the app has, and how to open it.
 *
 * `enter` (optional) is a card to click first, for the menus that only exist on
 * a detail page; `open` is what gets clicked — with the right button when
 * `contextmenu` is set, since most of these menus have no button of their own.
 *
 * A target that cannot be opened is reported as a HARNESS line and measures
 * nothing. It must never read as a pass: a gate that quietly covers half of
 * what it claims is how this class of bug survived two rounds.
 */
const TARGETS = [
    { name: "album header", route: "/albums", enter: ".album-card", open: "button.options" },
    { name: "album card", route: "/albums", open: ".album-card", contextmenu: true },
    { name: "artist card", route: "/artists", open: ".artist-card", contextmenu: true },
    { name: "playlist header", route: "/playlists", enter: ".p-card", open: "button.options" },
    { name: "playlist in sidebar", route: "/playlists", open: ".sidebar-playlist-item", contextmenu: true },
    { name: "track row", route: "/favorites", open: ".songlist-item", contextmenu: true },
    { name: "folder row", route: "/folder/$home", open: ".f-item", contextmenu: true },
    { name: "playlist folder in sidebar", route: "/playlists", open: ".sidebar-folder-header", contextmenu: true },
];

(async () => {
    const BASE = process.env.BASE || "http://localhost:1970";

    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 } });
    await ctx.addCookies([
        {
            name: "access_token_cookie",
            value: process.env.TOKEN,
            domain: new URL(BASE).hostname,
            path: "/",
        },
    ]);
    const page = await ctx.newPage();
    const requests = trackRequests(page);

    let measured = 0;
    let fail = 0;
    let opened = 0;

    for (const target of TARGETS) {
        // A fresh document per target. A hash-only goto keeps the previous view
        // on screen until the next route's data arrives, and onScreen would pick
        // a card there that is gone a moment later.
        await page.goto("about:blank");
        await page.goto(BASE + "/#" + target.route, { waitUntil: "load", timeout: 45000 });

        try {
            // A list still loading replaces the card between picking and clicking it.
            await settle(page, { requests });
            if (target.enter) {
                // Lists render through a virtual scroller: the first card is
                // not there when the network goes quiet, and the first one in
                // the DOM may be a pooled view parked off the page.
                await (await onScreen(page, target.enter)).click({ timeout: 15000 });
                await settle(page, { requests });
            }

            await (await onScreen(page, target.open)).click({
                button: target.contextmenu ? "right" : "left",
                timeout: 15000,
            });
        } catch (error) {
            console.error(`HARNESS: ${target.name} — could not open the menu (${error.message.split("\n")[0]})`);
            continue;
        }

        await settle(page, { quiet: 300 });

        const labels = await page.evaluate(() => {
            const canvas = document.createElement("canvas").getContext("2d");
            const out = [];

            for (const label of document.querySelectorAll(".context-item > .label")) {
                const box = label.getBoundingClientRect();
                if (!box.width) continue;

                const text = label.textContent.trim();
                canvas.font = getComputedStyle(label).font;

                out.push({
                    text,
                    // The box is what the row actually leaves the label — a
                    // submenu row pays 1.5rem of padding for the chevron sitting
                    // on top of it, and that is already subtracted here.
                    available: Math.round(box.width * 10) / 10,
                    needed: Math.round(canvas.measureText(text).width * 10) / 10,
                });
            }

            return out;
        });

        if (!labels.length) {
            console.error(`HARNESS: ${target.name} — menu opened but carried no labels`);
            continue;
        }

        opened++;
        let cut = 0;

        for (const label of labels) {
            measured++;
            // Half a pixel of slack: both numbers are fractions, and a label
            // sitting exactly on its limit is not the defect this looks for.
            if (label.needed > label.available + 0.5) {
                cut++;
                fail++;
                console.log(`FAIL ${target.name} — "${label.text}" needs ${label.needed}px, has ${label.available}px`);
            }
        }

        if (!cut) console.log(`OK   ${target.name} — ${labels.length} label(s) measured`);
    }

    await browser.close();

    console.log(`\n${measured} label(s) measured across ${opened} of ${TARGETS.length} menu(s)`);

    // A cut label outranks everything: it is a finding, whatever else failed.
    if (fail) process.exit(1);
    if (!measured) {
        console.error("HARNESS: measured nothing — no menu could be opened");
        process.exit(2);
    }
    // A menu left unopened is NOT a pass (see TARGETS). Until 2026-11-26 this
    // exited 0 here, and every deploy printed MENU_LABEL_FIT_OK for 6 of 8.
    if (opened < TARGETS.length) {
        console.error(`HARNESS: only ${opened} of ${TARGETS.length} menus could be opened — see the HARNESS lines above`);
        process.exit(2);
    }
    process.exit(0);
})().catch(error => {
    console.error(`HARNESS: ${error.message}`);
    process.exit(2);
});
