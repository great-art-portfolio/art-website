/** Both the studio push and scheduled job read only the publication that
 * landed. An ordinary edit, sale or reorder keeps the id and sends nothing. */
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { parsePainting } from "../src/lib/painting-edit.ts";

export function publicationIds(before = "HEAD^", cwd = process.cwd()) {
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" });
  const changed = git(
    "diff",
    "--no-renames",
    "--name-status",
    "--diff-filter=AM",
    "-z",
    before,
    "HEAD",
    "--",
    "src/content/paintings/*.md",
  ).split("\0");
  const ids = new Set();
  for (let i = 0; i + 1 < changed.length; i += 2) {
    const path = changed[i + 1];
    const after = parsePainting(git("show", "HEAD:" + path));
    if (!after?.announcementId || after.draft || after.trash) continue;
    const prior =
      changed[i] === "A"
        ? null
        : parsePainting(git("show", before + ":" + path));
    if (prior?.announcementId !== after.announcementId)
      ids.add(after.announcementId);
  }
  return [...ids];
}

/** Only a missing deployment is safe to retry here. Never retry an
 * uncertain provider result. D1 also guards against overlapping runs. */
export async function sendAlerts(
  site,
  token,
  id,
  waitMs = 45 * 60_000,
  pollMs = 30_000,
) {
  const until = Date.now() + waitMs;
  let lookupRetries = 3;
  for (;;) {
    const res = await fetch(site + "/api/notify", {
      method: "POST",
      redirect: "error",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email: true, announcementId: id }),
    });
    if (res.status === 404 && Date.now() + pollMs <= until) {
      await new Promise((resolve) => setTimeout(resolve, pollMs));
      continue;
    }
    if (!res.ok)
      throw new Error(
        "notify answered " + res.status + ": " + (await res.text()),
      );
    const result = await res.json();
    // Retry only when the server confirmed the lookup failed before sending.
    if (
      result.retryable === true &&
      result.failed &&
      !result.emailed &&
      lookupRetries > 0 &&
      Date.now() + pollMs <= until
    ) {
      lookupRetries--;
      await new Promise((resolve) => setTimeout(resolve, pollMs));
      continue;
    }
    if (
      result.failed ||
      (!result.emailed && !result.repeat && result.emailTotal !== 0)
    )
      throw new Error("The painting email failed. Check the broadcast logs.");
    return result;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const ids = publicationIds(process.env.BEFORE);
  if (!ids.length) console.log("No new painting announcements.");
  const token = process.env.ALERTS_TOKEN;
  if (ids.length && !token) throw new Error("Missing ALERTS_TOKEN");
  for (const id of ids) {
    try {
      const result = await sendAlerts("https://barbart.ca", token, id);
      console.log(
        result.repeat ? "Already handled." : "Recipients: " + result.emailTotal,
      );
    } catch (err) {
      console.error("Could not confirm announcement " + id, err);
      process.exitCode = 1;
    }
  }
}
