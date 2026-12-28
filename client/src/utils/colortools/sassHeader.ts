import { sassPalettes } from "./sassPalettes";

/**
 * What stands in front of every component's styles (vite.config.ts, `additionalData`).
 * In a module of its own so that the tests compile with the very same header
 * (src/components/__tests__/compiledCss.ts).
 *
 * Feed the brand + memphis colours from the single JSON source into
 * SCSS. These win over the `!default` fallbacks in _variables.scss
 * and _candy.scss, which turns the palette roles into the literal map
 * `$mem-palette-static` and then into `var(--mem-*)` (#395). The
 * legacy $candy-* aliases are NOT injected: _candy.scss points them at
 * the memphis roles unconditionally, so an injected value never won.
 */
export function sassHeader(brandColors: typeof import("../../brand-colors.json")): string {
  return (
    `$brand-green: ${brandColors.green}; $brand-red: ${brandColors.red}; ` +
    `$mem-ink: ${brandColors.memphis.ink}; $mem-paper: ${brandColors.memphis.paper}; ` +
    `$mem-panel: ${brandColors.memphis.panel}; $mem-teal: ${brandColors.memphis.teal}; ` +
    `$mem-yellow: ${brandColors.memphis.yellow}; $mem-coral: ${brandColors.memphis.coral}; ` +
    `$mem-lavender: ${brandColors.memphis.lavender}; $mem-pink: ${brandColors.memphis.pink}; ` +
    `$mem-blue: ${brandColors.memphis.blue}; $mem-kraft: ${brandColors.memphis.kraft}; ` +
    `$mem-lime: ${brandColors.memphis.lime}; $mem-gold: ${brandColors.memphis.gold}; ` +
    `$mem-sea: ${brandColors.memphis.sea}; $mem-orchid: ${brandColors.memphis.orchid}; ` +
    `$mem-palettes: ${sassPalettes(brandColors.palettes)}; ` +
    `$mem-blush: ${brandColors.memphis.blush}; $mem-blush-soft: ${brandColors.memphis.blushSoft}; ` +
    `$mem-text-muted: ${brandColors.memphis.textMuted}; ` +
    `$mem-dark-ground: ${brandColors.memphisDark.ground}; ` +
    `$mem-dark-panel: ${brandColors.memphisDark.panel}; ` +
    `$mem-dark-soft: ${brandColors.memphisDark.soft}; ` +
    `$mem-dark-line: ${brandColors.memphisDark.line}; ` +
    `$mem-dark-text: ${brandColors.memphisDark.text}; ` +
    `$mem-dark-text-muted: ${brandColors.memphisDark.textMuted}; ` +
    `$mem-dark-content-text: ${brandColors.memphisDark.contentText}; ` +
    `$mem-dark-content-muted: ${brandColors.memphisDark.contentMuted}; ` +
    `$mem-dark-grid-line: ${brandColors.memphisDark.gridLine}; ` +
    `$mem-dark-pastel-paper: ${brandColors.memphisDark.pastelPaper}; ` +
    `@import "@/assets/scss/_variables.scss", "@/assets/scss/_mixins.scss", "@/assets/scss/_candy.scss", "@/assets/scss/_motion.scss", "@/assets/scss/Global/_buttons.scss";`
  );
}
