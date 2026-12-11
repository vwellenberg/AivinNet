import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatDateAdded, newestReleaseFirst, releaseYear } from "../dates";

// Fixed "now": 2026-07-12T12:00:00Z
const NOW = Date.UTC(2026, 6, 12, 12, 0, 0);
const nowSeconds = Math.floor(NOW / 1000);

describe("formatDateAdded", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns 'just now' for very recent timestamps", () => {
    expect(formatDateAdded(nowSeconds - 30)).toBe("just now");
  });

  it("treats future timestamps (clock skew) as 'just now'", () => {
    expect(formatDateAdded(nowSeconds + 120)).toBe("just now");
  });

  it("formats minutes with singular/plural", () => {
    expect(formatDateAdded(nowSeconds - 60)).toBe("1 minute ago");
    expect(formatDateAdded(nowSeconds - 5 * 60)).toBe("5 minutes ago");
  });

  it("formats hours", () => {
    expect(formatDateAdded(nowSeconds - 60 * 60)).toBe("1 hour ago");
    expect(formatDateAdded(nowSeconds - 23 * 60 * 60)).toBe("23 hours ago");
  });

  it("formats days", () => {
    expect(formatDateAdded(nowSeconds - 24 * 60 * 60)).toBe("1 day ago");
    expect(formatDateAdded(nowSeconds - 3 * 24 * 60 * 60)).toBe("3 days ago");
  });

  it("formats weeks up to four", () => {
    expect(formatDateAdded(nowSeconds - 7 * 24 * 60 * 60)).toBe("1 week ago");
    expect(formatDateAdded(nowSeconds - 27 * 24 * 60 * 60)).toBe("3 weeks ago");
  });

  it("switches to an absolute short date from ~4 weeks on", () => {
    const fourWeeks = nowSeconds - 28 * 24 * 60 * 60;
    expect(formatDateAdded(fourWeeks)).toBe("Jun 14, 2026");
  });

  it("formats old dates absolutely", () => {
    const jan5 = Math.floor(Date.UTC(2026, 0, 5, 12, 0, 0) / 1000);
    expect(formatDateAdded(jan5)).toBe("Jan 5, 2026");
  });
});

describe("releaseYear", () => {
  // A tag "2020" is stored as 2020-01-01T00:00 UTC (server `taglib.parse_date`).
  // `getFullYear()` reads it in the browser's zone: 2019 anywhere west of UTC (#391).
  const NEW_YEAR_2020 = Date.UTC(2020, 0, 1) / 1000;

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reads the year in UTC, as the server stored it", () => {
    // A browser west of UTC, whatever zone this runner is in.
    vi.spyOn(Date.prototype, "getFullYear").mockReturnValue(2019);

    expect(releaseYear(NEW_YEAR_2020)).toBe(2020);
  });

  it("gives the year of a full date", () => {
    expect(releaseYear(Date.UTC(1987, 6, 15) / 1000)).toBe(1987);
  });

  it("shows nothing for an unknown date", () => {
    expect(releaseYear(null)).toBe("");
    expect(releaseYear(undefined)).toBe("");
  });

  it("reads a 1970 tag (timestamp 0) as 1970, not as unknown", () => {
    expect(releaseYear(0)).toBe(1970);
  });

  it("reads a year before 1970", () => {
    expect(releaseYear(Date.UTC(1967, 0, 1) / 1000)).toBe(1967);
  });
});

describe("newestReleaseFirst", () => {
  const year = (y: number) => Date.UTC(y, 0, 1) / 1000;

  it("puts 1970 between later and earlier years, and no year last", () => {
    const albums = [
      { title: "Demo", date: null },
      { title: "Trespass", date: year(1970) },
      { title: "Genesis", date: year(1983) },
      { title: "Pet Sounds", date: year(1966) },
    ];

    expect(albums.sort(newestReleaseFirst).map((a) => a.title)).toEqual(["Genesis", "Trespass", "Pet Sounds", "Demo"]);
  });
});
