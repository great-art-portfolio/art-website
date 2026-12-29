import { readReceipt } from "./receipt";

// A typed address needs a fresh spam check. A link from the visitor's
// inbox already carries proof and must never be forwarded on a redirect.
type CollectorRequest = { email: string; locale: string } & (
  | { action: "subscribe" | "unsubscribe"; turnstileToken: string }
  | { action: "confirm" | "unsubscribe"; token: string }
);

type CollectorResult =
  | { outcome: "ok"; devConfirmUrl?: string }
  | { outcome: "invalid" | "check" | "retry" };

export async function submitCollector(
  request: CollectorRequest,
): Promise<CollectorResult> {
  try {
    const response = await fetch("/api/collectors", {
      signal: AbortSignal.timeout(30_000),
      redirect: "error",
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    });
    if (response.status === 400) return { outcome: "invalid" };
    if (response.status === 403) return { outcome: "check" };
    const receipt = await readReceipt(response);
    if (!receipt) return { outcome: "retry" };
    if (request.action !== "subscribe") return { outcome: "ok" };
    // The list can accept a join while the actual email fails.
    if (!("emailed" in receipt) || receipt.emailed !== true)
      return { outcome: "retry" };
    if (
      "devConfirmUrl" in receipt &&
      typeof receipt.devConfirmUrl === "string" &&
      receipt.devConfirmUrl !== ""
    )
      return { outcome: "ok", devConfirmUrl: receipt.devConfirmUrl };
    return { outcome: "ok" };
  } catch {
    return { outcome: "retry" };
  }
}
