import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  alreadyEmail,
  confirmEmail,
  goodbyeEmail,
  inquiryEmail,
} from "../../functions/_lib/notify.ts";
import { LOCALES } from "../../src/i18n/locales.ts";

describe("inquiryEmail", () => {
  const inquiry = {
    topic: "painting",
    paintingTitle: "First Thaw",
    priceCents: 12500,
    buyerName: "Jo",
    buyerEmail: "jo@example.com",
    message: "Is it still available?",
  };

  it("gives the artist the painting, price, buyer details and message", () => {
    const { subject, text } = inquiryEmail(inquiry);
    assert.match(subject, /First Thaw/);
    assert.match(text, /Jo.*jo@example\.com/);
    assert.match(text, /Price: \$125 CAD/);
    assert.match(text, /Is it still available\?/);
    assert.doesNotMatch(text, /read your site in/);
  });

  it("flags a blank message and tells the artist when the buyer read a translation", () => {
    const { text } = inquiryEmail({ ...inquiry, message: "", locale: "fr" });
    assert.match(text, /\(No message\)/);
    assert.match(text, /French/);
  });
});

it("keeps the confirmation link and localizes all three subscriber emails", () => {
  const link = "https://barbart.ca/email/confirmed?token=abc123";
  const english = confirmEmail(link);
  for (const { code } of LOCALES) {
    const confirmation = confirmEmail(link, code);
    assert.ok(confirmation.text.includes(link), code);
    if (code === "en") continue;
    assert.notEqual(confirmation.subject, english.subject, code);
    assert.notEqual(alreadyEmail(code).subject, alreadyEmail().subject, code);
    assert.notEqual(goodbyeEmail(code).text, goodbyeEmail().text, code);
  }
});
