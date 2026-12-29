import { AUTOSAVE_MAX_AGE_MS } from "../../lib/autosave";
import type { PhotoJob } from "../../lib/photo-render";

/** Only studio images go here. Keep the original for non-destructive
 * crop and rotation, and the upload-ready JPEG for each new close-up. */
export interface MainPhoto<T = Blob> {
  source: T;
  rotation: PhotoJob["rotation"];
  fix: PhotoJob["fix"];
}
export interface DetailBackup<T = Blob> {
  original: string[];
  items: { name: string; blob?: T }[];
  added: string[];
}
export interface PhotoBackup<T = Blob> {
  id: string;
  key: string;
  savedAt: number;
  version: string;
  main: MainPhoto<T> | null;
  details: DetailBackup<T> | null;
}

const store = "snapshots";
let connection: Promise<IDBDatabase> | undefined;

function open() {
  return (connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("studio-photos", 1);
    request.onupgradeneeded = () => {
      const photos = request.result.createObjectStore(store, { keyPath: "id" });
      photos.createIndex("age", "savedAt");
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        connection = undefined;
      };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Photo storage unavailable"));
  }));
}

/** Prune abandoned rooms on the next studio visit, without loading blobs. */
export async function prunePhotos() {
  const db = await open();
  const photos = db.transaction(store, "readwrite").objectStore(store);
  const old = IDBKeyRange.upperBound(Date.now() - AUTOSAVE_MAX_AGE_MS, true);
  const cursor = photos.index("age").openKeyCursor(old);
  cursor.onsuccess = () => {
    const row = cursor.result;
    if (row) {
      photos.delete(row.primaryKey);
      row.continue();
    }
  };
}

// WebKit in private browsing can store ArrayBuffers but reject Blobs.
// Prefer native Blob storage to avoid extra copies of large camera files.
interface Bytes {
  type: string;
  bytes: ArrayBuffer;
}
async function mapPhotos<A, B>(
  data: PhotoBackup<A>,
  convert: (file: A) => Promise<B>,
): Promise<PhotoBackup<B>> {
  const { main, details } = data;
  return {
    ...data,
    main: main && { ...main, source: await convert(main.source) },
    details: details && {
      ...details,
      items: await Promise.all(
        details.items.map(async ({ name, blob }) =>
          blob === undefined ? { name } : { name, blob: await convert(blob) },
        ),
      ),
    },
  };
}

export async function readPhotos(
  key: string,
  id: string,
): Promise<PhotoBackup | undefined> {
  const db = await open();
  type Stored = PhotoBackup<Blob | Bytes>;
  const data = await new Promise<Stored | undefined>((resolve, reject) => {
    const request: IDBRequest<Stored | undefined> = db
      .transaction(store)
      .objectStore(store)
      .get(id);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  if (data?.key !== key || Date.now() - data.savedAt > AUTOSAVE_MAX_AGE_MS)
    return;
  return mapPhotos(data, (file) =>
    Promise.resolve(
      file instanceof Blob ? file : new Blob([file.bytes], { type: file.type }),
    ),
  );
}

async function write(
  previous: string | undefined,
  next?: PhotoBackup<Blob | Bytes>,
) {
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    const photos = tx.objectStore(store);
    if (next) photos.put(next);
    if (previous) photos.delete(previous);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}

let useBytes = false;
let pending = Promise.resolve();

/** Serialize changes so a slow conversion cannot outlive a later save.
 * Retire only the previous ID, in the same transaction as its replacement. */
export function replacePhotos(
  previous: string | undefined,
  next?: PhotoBackup,
) {
  const operation = pending.then(async () => {
    if (!next) return write(previous);
    if (!useBytes) {
      try {
        await write(previous, next);
        return;
      } catch (error) {
        if (
          !(error instanceof DOMException) ||
          !["UnknownError", "DataCloneError"].includes(error.name)
        )
          throw error;
        useBytes = true;
      }
    }
    await write(
      previous,
      await mapPhotos(next, async (file) => ({
        type: file.type,
        bytes: await file.arrayBuffer(),
      })),
    );
  });
  // An individual failure is reported to its room. Later saves can still run.
  pending = operation.catch(() => {});
  return operation;
}
