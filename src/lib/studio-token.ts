/** Studio API token stored in this browser, or "" when unavailable. */
export function getApiToken(): string {
  try {
    return (
      localStorage.getItem("ADMIN_API_TOKEN") ??
      sessionStorage.getItem("ADMIN_API_TOKEN") ??
      ""
    );
  } catch {
    return "";
  }
}

export function setApiToken(token: string): void {
  try {
    if (token === "") {
      localStorage.removeItem("ADMIN_API_TOKEN");
      sessionStorage.removeItem("ADMIN_API_TOKEN");
    } else {
      localStorage.setItem("ADMIN_API_TOKEN", token);
      sessionStorage.removeItem("ADMIN_API_TOKEN");
    }
  } catch {
    try {
      if (token === "") sessionStorage.removeItem("ADMIN_API_TOKEN");
      else sessionStorage.setItem("ADMIN_API_TOKEN", token);
    } catch {
      // Storage is blocked, so admin features are unavailable.
    }
  }
}
