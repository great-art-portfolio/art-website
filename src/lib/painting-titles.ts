import { parsePainting } from "./painting-edit.ts";
import { slugifyTitle } from "./site.ts";

interface Change {
  path: string;
  before: string | null;
  after: string;
}

/** A title owns both the public URL and the studio room. Only a create or
 * rename needs to check the rest of the collection. Read the directory and
 * its files from the same revision as the proposed commit. */
export async function titleConflict(
  changes: Change[],
  list: () => Promise<string[]>,
  read: (path: string) => Promise<string | null>,
): Promise<string | null> {
  const newTitles = new Map<string, string>();
  const replaced = new Set<string>();
  for (const { path, before, after } of changes) {
    const title = parsePainting(after)?.title;
    if (!title || (before && parsePainting(before)?.title === title)) continue;
    const slug = slugifyTitle(title);
    if (newTitles.has(slug)) return title;
    newTitles.set(slug, title);
    replaced.add(path);
  }
  if (!newTitles.size) return null;
  const paths = (await list())
    .filter((name) => name.endsWith(".md"))
    .map((name) => "src/content/paintings/" + name)
    .filter((path) => !replaced.has(path));
  // Bound parallel GitHub requests on larger collections.
  for (let i = 0; i < paths.length; i += 5) {
    const contents = await Promise.all(
      paths.slice(i, i + 5).map((path) => read(path)),
    );
    for (const content of contents) {
      const title = content && parsePainting(content)?.title;
      if (!title) throw new Error("Could not check the collection titles.");
      const conflict = newTitles.get(slugifyTitle(title));
      if (conflict) return conflict;
    }
  }
  return null;
}

export function titleConflictMessage(title: string): string {
  return `Another painting is already called "${title}" — give this one its own title.`;
}
