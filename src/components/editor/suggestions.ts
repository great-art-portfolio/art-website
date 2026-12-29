import { api } from "../../lib/api";
import { smallJpegDataUrl } from "../../lib/image";
import { $, maybe } from "../../lib/dom";
import { errorMessage } from "../../lib/errors";
import { readDims } from "./fields";
import type { Photos } from "./photos";

export function createSuggestions() {
  /** Sets a field as if she typed it, so the preview and autosave follow. */
  function fillField(
    id: "de-title" | "de-desc" | "de-alt",
    value: string,
  ): void {
    const el = $(id);
    el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }

  /** The photo the helper looks at: a new upload, else the saved one. */
  async function suggestPhoto(
    src: string,
    signal: AbortSignal,
  ): Promise<Blob | null> {
    const res = await fetch(src, { signal });
    return res.ok ? await res.blob() : null;
  }

  // An idea belongs to one photo. Keep words she typed or edited herself.
  let pending: AbortController | undefined;
  const alt = $("de-alt");
  alt.addEventListener("input", () => delete alt.dataset.suggested);
  function clearSuggestions(replacing: boolean): void {
    pending?.abort();
    const out = maybe("de-suggest-out");
    if (out) out.hidden = true;
    const status = maybe("de-suggest-status");
    if (status) status.textContent = "";
    if (replacing && alt.dataset.suggested) fillField("de-alt", "");
  }

  /** Writing helper: title, description, and alt text ideas from the photo.
   * Shown only when the server has its key. Nothing is filled in until she
   * taps an idea, except alt text when that field is still empty. */
  function initSuggest(
    photos: Pick<
      Photos,
      "photoSettled" | "uploadGen" | "preparedBlob" | "sharePhotoUrl"
    >,
  ): void {
    const box = maybe("de-suggest");
    if (box === null) return;
    void api.suggestEnabled().then((on) => {
      if (!box.isConnected) return;
      box.hidden = !on;
    });
    const go = $("de-suggest-go");
    const say = (msg: string): void => {
      const status = maybe("de-suggest-status");
      if (status !== null) status.textContent = msg;
    };
    go.addEventListener("click", () => {
      void (async () => {
        if (!(await photos.photoSettled())) return;
        const gen = photos.uploadGen;
        const current = () =>
          gen === photos.uploadGen &&
          box.isConnected &&
          !document.querySelector(".studio-toolbar [data-busy]");
        if (!current() || go.disabled) return;
        const src = photos.sharePhotoUrl();
        if (!photos.preparedBlob && src === "") {
          say("Add a photo first — the helper works from the picture.");
          return;
        }
        // A saved photo can take time to download. Lock before fetching it
        // so a second tap cannot start another request for the same photo.
        pending = new AbortController();
        const { signal } = pending;
        go.disabled = true;
        go.dataset.busy = "";
        go.setAttribute("aria-busy", "true");
        const idle = go.textContent;
        go.textContent = "Looking at the painting…";
        say("This takes about 15 seconds.");
        try {
          const photo =
            photos.preparedBlob ??
            (await suggestPhoto(src, signal).catch(() => null));
          if (!current()) return;
          if (photo === null) {
            say("The helper couldn’t load the photo. Try again in a minute.");
            return;
          }
          const image = await smallJpegDataUrl(photo);
          // Resizing can outlast the room or a photo replacement. Check
          // before reading any fields from the current document or sending.
          if (!current()) return;
          const { widthIn, heightIn } = readDims();
          const ideas = await api.suggest(
            {
              image,
              title: $("de-title").value.trim(),
              medium: $("de-medium").value.trim(),
              widthIn,
              heightIn,
              notes: $("de-suggest-notes").value.trim(),
            },
            signal,
          );
          if (!current()) return;
          const titles = $("de-suggest-titles");
          titles.replaceChildren(
            ...ideas.titles.map((title) => {
              const chip = document.createElement("button");
              chip.type = "button";
              chip.textContent = title;
              chip.setAttribute("aria-pressed", "false");
              chip.addEventListener("click", () => {
                fillField("de-title", title);
                for (const other of titles.querySelectorAll("button"))
                  other.setAttribute("aria-pressed", String(other === chip));
              });
              return chip;
            }),
          );
          $("de-suggest-desc").textContent = ideas.description;
          $("de-suggest-out").hidden = false;
          const altFilled = $("de-alt").value.trim() === "" && ideas.alt !== "";
          if (altFilled) {
            fillField("de-alt", ideas.alt);
            alt.dataset.suggested = "1";
          }
          say(
            altFilled
              ? "Here are some ideas. The alt text is filled in too."
              : "Here are some ideas. Tap again for different ones.",
          );
        } catch (err) {
          if (current()) say(errorMessage(err));
        } finally {
          pending = undefined;
          if (go.isConnected) {
            if (!current()) say("");
            go.disabled = false;
            delete go.dataset.busy;
            go.removeAttribute("aria-busy");
            go.textContent = idle;
          }
        }
      })();
    });
    $("de-suggest-use-desc").addEventListener("click", () => {
      fillField("de-desc", $("de-suggest-desc").textContent ?? "");
      say("Description added — change any words you like.");
    });
  }

  return { clearSuggestions, initSuggest };
}
