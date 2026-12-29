/** An HTTP success alone can be a fallback page. Only the API's explicit
 * acknowledgement lets a form clear the words the visitor submitted. */
export async function readReceipt(res: Response) {
  if (!res.ok || res.redirected) return null;
  const data: unknown = await res.json().catch(() => null);
  return data && typeof data === "object" && "ok" in data && data.ok === true
    ? data
    : null;
}
