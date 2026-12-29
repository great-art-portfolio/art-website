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
  it("reads old and scheduled notes with or without an end date", () => {
    const text = "Find me Sunday!";
    for (const expires of [null, "2026-09-19"]) {
      const raw = formatAnnouncement(text, expires);
      assert.equal(raw, expires ? `expires: ${expires}\n${text}` : text);
      assert.deepEqual(parseAnnouncement(raw), { text, expires });
      const starts = "2026-09-01";
      assert.deepEqual(
        parseAnnouncement(formatAnnouncement(text, expires, starts)),
        { text, expires, starts },
      );
    }
    for (const note of ["starts: 2027-05-21", "expires: 2027-06-30"]) {
      assert.deepEqual(parseAnnouncement(formatAnnouncement(note, null)), {
        text: note,
        expires: null,
      });
      assert.deepEqual(
        parseAnnouncement(formatAnnouncement(note, null, "2027-05-01")),
        {
          text: note,
          starts: "2027-05-01",
          expires: null,
        },
      );
    }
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
  it("counts both endpoints across months, leap days and DST", () => {
    assert.equal(expiryForDuration(1, "2027-02-01"), "2027-02-01");
    assert.equal(expiryForDuration(7, "2027-02-01"), "2027-02-07");
    assert.equal(expiryForDuration(3, "2028-02-28"), "2028-03-01");
    assert.equal(expiryForDuration(14, "2026-03-08"), "2026-03-21");
  });

  it("rolls over at Calgary midnight before and after the 2026 time change", () => {
    assert.equal(todayKey(new Date("2026-01-15T06:59:59Z")), "2026-01-14");
    assert.equal(todayKey(new Date("2026-01-15T07:00:00Z")), "2026-01-15");
    assert.equal(todayKey(new Date("2027-02-08T05:59:59Z")), "2027-02-07");
    assert.equal(todayKey(new Date("2027-02-08T06:00:00Z")), "2027-02-08");
    assert.equal(todayKey(new Date("2027-07-08T05:59:59Z")), "2027-07-07");
    assert.equal(todayKey(new Date("2027-07-08T06:00:00Z")), "2027-07-08");
  });

  it("distinguishes scheduled, active and past notes in the studio", () => {
    const note = {
      text: "Winter show",
      starts: "2027-02-01",
      expires: "2027-02-07",
    };
    assert.match(bannerStatus(note, "2027-01-31"), /^Scheduled from/);
    assert.equal(isExpired(note.expires, note.starts), false);
    assert.equal(isExpired(note.expires, note.expires), false);
    assert.equal(isExpired(note.expires, "2027-02-08"), true);
    assert.equal(isExpired(null, "2030-01-01"), false);
    assert.match(bannerStatus(note, note.starts), /^Showing now through/);
    assert.match(bannerStatus(note, note.expires), /Today is the last day/);
    assert.match(bannerStatus(note, "2027-02-08"), /^Ended/);
  });
});
