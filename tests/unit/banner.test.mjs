import { todayKey } from "../../src/lib/painting-edit.ts";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  bannerStatus,
  expiryForDuration,
  formatAnnouncement,
  isExpired,
  parseAnnouncement,
} from "../../src/lib/banner.ts";

describe("announcement files", () => {
  it("round-trips plain and dated notes, including legacy files", () => {
    const text = "Find me Sunday!";
    for (const expires of [null, "2026-09-19"]) {
      const raw = formatAnnouncement(text, expires);
      assert.equal(raw, expires ? `expires: ${expires}\n${text}` : text);
      assert.deepEqual(parseAnnouncement(raw), { text, expires });
    }
  });

  it("treats a malformed first line as banner text", () => {
    assert.deepEqual(parseAnnouncement("expires: soon\nHi"), {
      text: "expires: soon\nHi",
      expires: null,
    });
  });

  it("clears the note and both dates for blank text", () => {
    assert.equal(formatAnnouncement("   ", "2027-02-07", "2027-02-01"), "");
    assert.deepEqual(parseAnnouncement("  \n"), { text: "", expires: null });
  });
});

describe("expiry", () => {
  it("shows through the expiry date, hides after", () => {
    assert.equal(isExpired("2026-09-19", "2026-09-18"), false);
    assert.equal(isExpired("2026-09-19", "2026-09-19"), false);
    assert.equal(isExpired("2026-09-19", "2026-09-20"), true);
    assert.equal(isExpired(null, "2030-01-01"), false);
  });

  it("counts both endpoints across months, leap days and DST", () => {
    assert.equal(expiryForDuration(1, "2027-02-01"), "2027-02-01");
    assert.equal(expiryForDuration(7, "2027-02-01"), "2027-02-07");
    assert.equal(expiryForDuration(3, "2028-02-28"), "2028-03-01");
    assert.equal(expiryForDuration(14, "2026-03-08"), "2026-03-21");
  });

  it("rolls over at Calgary midnight in winter and summer", () => {
    assert.equal(todayKey(new Date("2027-02-08T05:59:59Z")), "2027-02-07");
    assert.equal(todayKey(new Date("2027-02-08T06:00:00Z")), "2027-02-08");
    assert.equal(todayKey(new Date("2027-07-08T05:59:59Z")), "2027-07-07");
    assert.equal(todayKey(new Date("2027-07-08T06:00:00Z")), "2027-07-08");
  });

  it("preserves a scheduled start with or without an end date", () => {
    const starts = "2027-02-01";
    for (const expires of ["2027-02-07", null]) {
      const raw = formatAnnouncement("Winter show", expires, starts);
      assert.deepEqual(parseAnnouncement(raw), {
        text: "Winter show",
        starts,
        expires,
      });
    }
  });

  it("distinguishes scheduled, active and past notes in the studio", () => {
    const note = {
      text: "Winter show",
      starts: "2027-02-01",
      expires: "2027-02-07",
    };
    assert.match(bannerStatus(note, "2027-01-31"), /^Scheduled from/);
    assert.match(bannerStatus(note, note.starts), /^Showing now through/);
    assert.match(bannerStatus(note, note.expires), /Today is the last day/);
    assert.match(bannerStatus(note, "2027-02-08"), /^Ended/);
  });
});
