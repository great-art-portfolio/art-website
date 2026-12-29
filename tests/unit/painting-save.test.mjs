import { it } from "node:test";
import assert from "node:assert/strict";
import { parsePainting } from "../../src/lib/painting-edit.ts";
import {
  checkEdit,
  inspectUpload,
  requireSamePainting,
  mergePainting,
  visibilityChange,
} from "../../src/lib/painting-save.ts";
import { removeSavedBackup } from "../../src/lib/autosave.ts";

const original =
  '---\ntitle: "Snow"\nprice: 70.00\nwidthIn: 12\nuploadId: "one"\ndraft: true\n---\n\nFirst snow.\n';

it("keeps a sale and a newer size unless explicitly edited, including false and blank", () => {
  const latest = { ...parsePainting(original), sold: true, widthIn: "16" };
  const mine = mergePainting(latest, { title: "New snow" });
  assert.equal(mine.sold, true);
  assert.equal(mine.widthIn, "16");
  const cleared = mergePainting(latest, {
    sold: false,
    widthIn: null,
    price: 90,
  });
  assert.equal(cleared.sold, false);
  assert.equal(cleared.widthIn, "");
  assert.equal(cleared.price, "90.00");
});

it("retries only its own upload and recognizes both sides of an interrupted correction", () => {
  const correction = original.replace("Snow", "Ice");
  const upload = {
    slug: "snow",
    id: "one",
    before: original,
    content: correction,
  };
  const check = (text, draft = true) => inspectUpload(upload, text, draft).kind;
  assert.equal(check(null), "missing");
  assert.equal(check(original), "recover");
  assert.equal(check(correction), "recover");
  assert.equal(inspectUpload(upload, original, true).missingPhoto, false);
  const photo = {
    ...upload,
    content: correction.replace("price:", 'photoVersion: "new"\nprice:'),
  };
  assert.equal(inspectUpload(photo, original, true).missingPhoto, true);
  assert.equal(inspectUpload(photo, photo.content, true).missingPhoto, false);
  const detail = {
    ...upload,
    content: correction.replace(
      "price:",
      'detailPhotos: "detail-00000000-0000-0000-0000-000000000001.jpg"\nprice:',
    ),
  };
  assert.equal(inspectUpload(detail, original, true).missingDetails, true);
  assert.deepEqual(inspectUpload(detail, null, true), {
    kind: "missing",
    detailCount: 1,
  });
  assert.equal(
    inspectUpload(detail, detail.content, true).missingDetails,
    false,
  );
  assert.equal(check(original.replace('"one"', '"two"')), "occupied");
  assert.equal(check(original.replace("70.00", "90.00")), "changed");
  assert.equal(check(correction, false), "different-visibility");
  assert.equal(check("broken"), "occupied");
});

it("rechecks trash and publication on every edit, and the photo when replacing it", () => {
  const opened = parsePainting(original);
  const newer = { ...opened, photoVersion: "second" };
  assert.equal(requireSamePainting(newer, opened.uploadId), newer);
  for (const id of ["", "different"]) {
    assert.throws(() => requireSamePainting(newer, id), /replaced/);
  }
  assert.equal(checkEdit(newer, true, null), "ready");
  assert.equal(checkEdit(newer, true, opened), "photo");
  assert.equal(checkEdit({ ...opened, trash: true }, true, null), "trash");
  assert.equal(
    checkEdit({ ...opened, draft: false }, true, null),
    "visibility",
  );
});

it("can announce publication but never unpublishing, even with a saved email preference", () => {
  const date = "2026-12-01";
  assert.deepEqual(visibilityChange({ draft: true }, true, date), {
    kind: "publish",
    draft: false,
    announce: true,
    dateAdded: date,
  });
  assert.equal(visibilityChange({ draft: true }, false, date).announce, false);
  assert.deepEqual(visibilityChange({ draft: false }, true, date), {
    kind: "unpublish",
    draft: true,
    announce: false,
  });
});

it("a late response clears the submitted copy and leaves a newer backup at the same key", () => {
  const submitted = { key: "snow", raw: "first" };
  const stored = new Map([["snow", "second"]]);
  const store = {
    getItem: (key) => stored.get(key),
    removeItem: (key) => stored.delete(key),
  };
  removeSavedBackup(store, submitted);
  assert.equal(stored.get("snow"), "second");
  stored.set("snow", "first");
  removeSavedBackup(store, submitted);
  assert.equal(stored.has("snow"), false);
});
