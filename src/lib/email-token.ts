import { pageMessage } from "./page-data";

type EmailAction = "confirm" | "unsubscribe";

async function settleToken(
  action: EmailAction,
  email: string,
  token: string,
  locale: string,
): Promise<"ok" | "invalid" | "retry"> {
  try {
    const res = await fetch("/api/collectors", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        email,
        token,
        ...(locale !== "en" ? { locale } : {}),
      }),
    });
    if (res.status === 400) return "invalid";
    if (!res.ok) return "retry";
    const data: unknown = await res.json();
    return data && typeof data === "object" && "ok" in data && data.ok === true
      ? "ok"
      : "retry";
  } catch {
    return "retry";
  }
}

export function initEmailAction(): void {
  const main = document.getElementById("main");
  const action = main?.dataset.emailAction;
  const status = document.getElementById("email-token-say");
  if (
    !main ||
    !status ||
    status.dataset.wired ||
    (action !== "confirm" && action !== "unsubscribe")
  )
    return;
  status.dataset.wired = "1";
  const url = new URL(location.href);
  const email = url.searchParams.get("email");
  const token = url.searchParams.get("token");
  if (!email || !token) {
    status.textContent = pageMessage(
      "main",
      history.state?.emailAction === action ? "revisited" : "needsLink",
    );
    return;
  }

  // Consume this history entry before the POST. Back or Reload must never
  // rejoin someone who has since left, or send a second goodbye email.
  url.searchParams.delete("email");
  url.searchParams.delete("token");
  history.replaceState({ ...history.state, emailAction: action }, "", url);
  void settleToken(action, email, token, main.dataset.locale ?? "en").then(
    (result) => {
      if (status.isConnected) status.textContent = pageMessage("main", result);
    },
  );
}
