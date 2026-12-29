import { pageMessage } from "./page-data";
import { submitCollector } from "./collector-action";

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
  void submitCollector({
    action,
    email,
    token,
    locale: main.dataset.locale ?? "en",
  }).then(({ outcome }) => {
    if (status.isConnected)
      status.textContent = pageMessage(
        "main",
        outcome === "check" ? "retry" : outcome,
      );
  });
}
