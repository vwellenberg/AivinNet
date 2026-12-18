// Post-deploy gate for #1043. The bar itself fit while its controls ran off-screen.
// Env: TOKEN (required), BASE (default http://localhost:1970), SIZES (comma-separated WxH).
// Exit: 0 clean, 1 finding, 2 harness error. Playwright comes from NODE_PATH.
const { settle } = require("./settle");

// A finding outranks a harness error at a later size: the exit code must not hide it.
let failed = false;

function measure() {
  const bar = document.querySelector(".b-bar");
  const visible = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
    el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0;
  if (!bar || !visible(bar)) throw new Error("No visible .b-bar");
  const bounds = bar.getBoundingClientRect();
  const failures = [];
  // Half a pixel: rem sizes and centring land on fractions, and a rounding is not a finding.
  const slack = 0.5;
  function check(name, { left, top, right, bottom }) {
    if (left < -slack || top < Math.max(0, bounds.top) - slack || right > innerWidth + slack || bottom > innerHeight + slack) {
      failures.push(`${name} [${left},${top}..${right},${bottom}]`);
    }
  }
  check(".b-bar", bounds);
  let controls = 0;
  let seek = false;
  for (const el of bar.querySelectorAll("button, a, input, .np-image")) {
    if (el.closest(".track-info") || !visible(el)) continue;
    controls++;
    const name = el.id ? "#" + el.id : el.tagName + "." + el.className;
    const rect = el.getBoundingClientRect();
    check(name, rect);
    // The seek slider only: the volume slider names no thumb size of its own, its box is checked above.
    if (el.id !== "progress") continue;

    seek = true;
    const thumb = getComputedStyle(el).getPropertyValue("--range-thumb").trim();
    if (!/^[\d.]+(rem|px)$/.test(thumb)) throw new Error(`${name}: unknown thumb size '${thumb}'`);
    const unit = thumb.endsWith("rem") ? parseFloat(getComputedStyle(document.documentElement).fontSize) : 1;
    const radius = parseFloat(thumb) * unit / 2;
    const y = rect.top + rect.height / 2;
    // At either end the knob stays inside the input horizontally.
    check(name + " thumb", { left: rect.left, right: rect.right, top: y - radius, bottom: y + radius });
    for (const x of [rect.left + 1, rect.left + rect.width / 2, rect.right - 1]) {
      const hit = document.elementFromPoint(x, y);
      if (hit !== el) failures.push(`${name} at ${x},${y} hit ${hit ? hit.tagName + "." + hit.className : "nothing"}`);
    }
  }
  if (!controls) throw new Error("No visible player controls");
  // The stacked phone card has a read-only progress line instead of a slider.
  if (!seek && (innerWidth > 900 || (innerHeight <= 500 && innerWidth > innerHeight))) {
    failures.push("no visible seek slider");
  }
  return { controls, failures, width: innerWidth, height: innerHeight };
}

(async () => {
  const { TOKEN, BASE = "http://localhost:1970",
    SIZES = "412x915,915x412,412x915,430x932,932x430,390x844,844x390,1280x500,1440x900" } = process.env;
  if (!TOKEN) throw new Error("TOKEN required");
  const { chromium } = require("playwright");
  const browser = await chromium.launch();
  let page;
  let touch;
  for (const size of SIZES.split(",")) {
    if (!/^[1-9]\d*x[1-9]\d*$/.test(size)) throw new Error("Invalid size: " + size);
    const [width, height] = size.split("x").map(Number);
    const mobile = width < 1024;
    if (touch !== mobile) {
      if (page) await page.context().close();
      touch = mobile;
      const ctx = await browser.newContext({
        viewport: { width, height }, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 3 : 1,
      });
      await ctx.addCookies([{ name: "access_token_cookie", value: TOKEN, url: BASE }]);
      page = await ctx.newPage();
      await page.goto(BASE + "/#/nowplaying/home", { waitUntil: "networkidle", timeout: 45000 });
    } else {
      await page.setViewportSize({ width, height });
    }
    const rest = await settle(page);
    if (!rest.settled) console.warn(`WARN ${size} forced animations to finish: ${rest.running.join(", ")}`);
    const result = await page.evaluate(measure);
    if (result.width !== width || result.height !== height) {
      result.failures.push(`viewport ${result.width}x${result.height}`);
    }
    const bad = result.failures.length > 0;
    if (bad) failed = true;
    console.log(`${bad ? "FAIL" : "OK"} ${size} controls=${result.controls} ${result.failures.join(" | ")}`);
  }
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch((error) => {
  console.error("HARNESS:", error.message);
  process.exit(failed ? 1 : 2);
});
