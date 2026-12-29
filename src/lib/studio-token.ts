const key = "ADMIN_API_TOKEN";

/** Private browsing can block device storage but still allow tab storage. */
export function getApiToken(): string {
  try {
    const saved = localStorage.getItem(key);
    if (saved !== null) return saved;
  } catch {
    // The tab may still have a temporary token.
  }
  try {
    return sessionStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

export function setApiToken(token: string): "device" | "tab" | null {
  let stored = false;
  try {
    if (token) localStorage.setItem(key, token);
    else localStorage.removeItem(key);
    stored = true;
  } catch {
    // Still try the tab, including on sign-out.
  }
  try {
    if (!stored && token) sessionStorage.setItem(key, token);
    else sessionStorage.removeItem(key);
  } catch {
    if (!stored || !token) return null;
    // A successful device write takes precedence over the tab.
  }
  if (getApiToken() !== token) return null;
  return stored ? "device" : "tab";
}
