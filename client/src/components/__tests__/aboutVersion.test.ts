import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

import pkg from "../../../package.json";
import About from "@/components/SettingsView/About.vue";

const { settings } = vi.hoisted(() => ({ settings: { version: "2026.9.0" } }));
vi.mock("@/stores/settings", () => ({ default: () => settings }));

// ---------------------------------------------------------------------------
// ONE PRODUCT VERSION, AND IT IS THE RELEASE.
//
// Two version numbers meet in this pane, and they follow different schemes:
//
//   the RELEASE      CalVer, e.g. 2026.9.0 — what a user downloaded, reported
//                    by the server (settings store)
//   the WEB CLIENT   SemVer, e.g. 1.7.50 — a build number from package.json,
//                    bumped by hand because the client is deployed on its own
//
// They used to sit the other way round: the client's number in bold as "AivinNet
// v1.7.50", the release small underneath as "Server v…". Someone installing
// release v2026.9.0 therefore read a completely different number in the app —
// and the one that matters for "which version do I have?" was the small one.
// ---------------------------------------------------------------------------

const about = () => mount(About, { global: { stubs: { ClientReset: true } } });

describe("About: versions", () => {
  it("shows the release as THE version", () => {
    settings.version = "2026.9.0";
    expect(about().find(".version").text()).toBe("AivinNet v2026.9.0");
  });

  it("does not put the client's build number in that line", () => {
    // Also while the server has not answered yet: the name alone, no number.
    settings.version = "";
    expect(about().find(".version").text()).toBe("AivinNet");
  });

  it("keeps the client build visible, named for what it is", () => {
    // The client is deployed separately here, so its number answers "did my
    // deploy land?" — it just must not pose as the product version.
    expect(about().find(".build").text()).toBe(`Web client build ${pkg.version}`);
  });
});
