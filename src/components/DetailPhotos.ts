import type { DetailBackup } from "./editor/photo-backup";
import { api } from "../lib/api";
import { MAX_BINARIES } from "../lib/commit-batches";
import { errorMessage } from "../lib/errors";
import { loadImageFile, prepareImage } from "../lib/image";

// Leave space in the same commit for the main photo and both AR models.
const limit = MAX_BINARIES - 3;
type Photo = { name: string; src: string; blob?: Blob };
const path = (name: string) => "src/content/paintings/" + name;
const detailName = () => "detail-" + crypto.randomUUID() + ".jpg";

export function editDetails(report: (msg: string) => void) {
  const picker = document.getElementById("de-detail-files");
  const add = document.getElementById("de-add-detail");
  const list = document.getElementById("de-detail-list");
  const count = document.getElementById("de-detail-count");
  if (
    !(picker instanceof HTMLInputElement) ||
    !(add instanceof HTMLButtonElement) ||
    !list ||
    !count
  )
    throw new Error("Missing photo controls.");
  const photos: Photo[] = Array.from(list.querySelectorAll("img"), (img) => ({
    name: img.dataset.name ?? "",
    src: img.src,
  }));
  const names = () => photos.map((p) => p.name);
  // After a reload the earlier upload's photos aren't in the picker.
  // A correction can land before its reply is lost, so remember which
  // names this picker owns even after she removes one.
  const addedHere = new Set<string>();
  const newName = () => {
    const name = detailName();
    addedHere.add(name);
    return name;
  };
  let original = names();
  const modified = () => names().join() !== original.join();
  let preparing = false;
  let changed: (() => Promise<void>) | undefined;
  const release = (photo: Photo) => {
    if (photo.src.startsWith("blob:")) URL.revokeObjectURL(photo.src);
  };
  document.addEventListener(
    "astro:before-swap",
    () => photos.forEach(release),
    { once: true },
  );

  const render = (focus?: Photo) => {
    count.textContent = preparing
      ? "Getting photos ready…"
      : photos.length + " of " + limit;
    add.disabled = preparing || photos.length >= limit;
    list.replaceChildren();
    photos.forEach((photo, i) => {
      const row = document.createElement("div");
      row.className = "tile-row";
      const thumbnail = new Image(68, 68);
      thumbnail.src = photo.src;
      thumbnail.alt = "Photo " + (i + 1);
      row.appendChild(thumbnail);
      const control = (label: string, action: () => void) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        button.setAttribute("aria-label", label + " photo " + (i + 1));
        button.disabled = preparing;
        button.addEventListener("click", async () => {
          const focused = document.activeElement === button;
          action();
          preparing = true;
          render();
          await changed?.();
          preparing = false;
          if (!list.isConnected) return;
          // Don't take focus back if she started typing during the backup.
          const refocus = focused && document.activeElement === document.body;
          render(refocus ? photo : undefined);
          if (refocus && !photos.includes(photo)) add.focus();
        });
        row.appendChild(button);
        return button;
      };
      let move;
      if (i > 0)
        move = control("Move up", () => {
          photos.splice(i, 1);
          photos.splice(i - 1, 0, photo);
        });
      control("Remove", () => {
        photos.splice(i, 1);
        release(photo);
      });
      list.appendChild(row);
      // Another Enter moves the same photo again. At the top, park focus
      // on the photo itself so a repeated key can't remove it.
      if (photo === focus) {
        thumbnail.tabIndex = -1;
        (move ?? thumbnail).focus();
      }
    });
  };
  render();
  add.addEventListener("click", () => picker.click());
  picker.addEventListener("change", async () => {
    const files = Array.from(picker.files ?? []);
    picker.value = "";
    if (!files.length) return;
    if (files.length + photos.length > limit) {
      report("Choose up to " + (limit - photos.length) + " more photos.");
      return;
    }
    preparing = true;
    render();
    const skipped: number[] = [];
    try {
      // Decode one camera photo at a time on a phone.
      for (const [index, file] of files.entries()) {
        if (!list.isConnected) return;
        let prepared;
        try {
          prepared = await prepareImage(await loadImageFile(file));
        } catch {
          skipped.push(index + 1);
          continue;
        }
        const { blob, previewUrl } = prepared;
        if (!list.isConnected) {
          URL.revokeObjectURL(previewUrl);
          return;
        }
        photos.push({
          name: newName(),
          src: previewUrl,
          blob,
        });
        await changed?.();
      }
      if (skipped.length && list.isConnected)
        report(
          `Couldn't add ${skipped.length === 1 ? "photo" : "photos"} ${skipped.join(", ")} from your selection. Check the photo list before saving.`,
        );
    } catch (err) {
      if (list.isConnected)
        report(errorMessage(err) + ". Check the photo list before saving.");
    } finally {
      preparing = false;
      if (list.isConnected) render();
    }
  });
  const diff = (saved: string[], kept: string[]) => ({
    edits: saved.join() === kept.join() ? {} : { detailPhotos: kept },
    files: photos.flatMap((p) =>
      p.blob && !saved.includes(p.name)
        ? [{ path: path(p.name), blob: p.blob }]
        : [],
    ),
    deletes: saved.filter((name) => !kept.includes(name)).map(path),
  });
  return {
    modified,
    onChange(callback: () => Promise<void>) {
      changed = callback;
    },
    snapshot(): DetailBackup | null {
      if (!modified() && !addedHere.size) return null;
      return {
        original,
        items: photos.map(({ name, blob }) =>
          blob ? { name, blob } : { name },
        ),
        added: [...addedHere],
      };
    },
    restore(saved: DetailBackup) {
      if (
        !list.isConnected ||
        preparing ||
        modified() ||
        saved.original.join() !== original.join() ||
        saved.items.length > limit
      )
        return false;
      // Existing names must come from the fresh file. Only this room's
      // generated filenames can contribute new bytes to a commit.
      const valid = (name: string) => /^detail-[a-f0-9-]{36}\.jpg$/.test(name);
      if (
        !saved.added.every(valid) ||
        new Set(saved.items.map((p) => p.name)).size !== saved.items.length
      )
        return false;
      const restored: Photo[] = [];
      for (const { name, blob } of saved.items) {
        const current = photos.find((p) => p.name === name);
        if (current) restored.push(current);
        else if (
          saved.added.includes(name) &&
          blob instanceof Blob &&
          blob.type === "image/jpeg"
        )
          restored.push({ name, blob, src: "" });
        else return false;
      }
      for (const item of restored)
        if (item.blob) item.src = URL.createObjectURL(item.blob);
      for (const photo of photos) if (!restored.includes(photo)) release(photo);
      photos.splice(0, photos.length, ...restored);
      for (const name of saved.added) addedHere.add(name);
      render();
      return true;
    },
    // An interrupted upload may own these files already. A separate
    // painting must be able to remove its copies independently.
    separateUpload() {
      addedHere.clear();
      for (const photo of photos) if (photo.blob) photo.name = newName();
      changed?.();
    },
    get count() {
      return photos.length;
    },
    acceptSaved(saved: string[]) {
      original = saved;
    },
    preparing: () => preparing,
    // Only the missing thumbnails need a repo read. Install the new list
    // and its comparison baseline together, before allowing any edits.
    async refresh(saved: string[]) {
      if (original.join() === saved.join()) {
        render();
        return true;
      }
      count.textContent = "Loading saved photos…";
      const sources = await Promise.all(
        saved.map(async (name) => {
          const built = photos.find((photo) => photo.name === name);
          return built?.src ?? (await api.getPhoto(path(name)));
        }),
      );
      if (!list.isConnected) return false;
      if (sources.includes(null)) {
        count.textContent = "The saved photos couldn’t load.";
        report("The latest extra photos couldn’t load. Please try again.");
        return false;
      }
      const updated: Photo[] = [];
      for (const [i, name] of saved.entries()) {
        const src = sources[i];
        if (!src) return false;
        updated.push({
          name,
          src: typeof src === "string" ? src : URL.createObjectURL(src),
        });
      }
      photos.splice(0, photos.length, ...updated);
      original = names();
      render();
      return true;
    },
    // After a reload the file inputs are empty. Preserve the photos from
    // the first save and append only genuinely new ones.
    forRetry(saved: string[], sameRoom: boolean) {
      const kept = sameRoom
        ? names()
        : [...saved.filter((name) => !addedHere.has(name)), ...names()];
      if (kept.length > limit)
        throw new Error(
          "Too many extra photos. Check the saved painting first.",
        );
      return diff(saved, kept);
    },
    changes(latest: string[] = []) {
      if (modified() && original.join() !== latest.join())
        throw new Error(
          "The extra photos changed since you opened this painting. Reload it before changing them.",
        );
      return diff(original, names());
    },
  };
}
