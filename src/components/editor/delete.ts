import { maybe, maybeButton } from "../../lib/dom";
import { errorMessage } from "../../lib/errors";
import { editorStatus as setStatus } from "../studio/common";

/** Wires delete behind a confirmation modal. The confirm button stays
 * disabled for 3.5 seconds so the warning gets read. */
export function wireDelete(
  btnId: string,
  getTitle: () => string,
  doDelete: () => Promise<void>,
): void {
  // The id is a parameter, not a literal, so narrow by element type.
  const btn = maybeButton(btnId);
  const overlay = maybe("de-confirm");
  const body = maybe("de-confirm-body");
  const no = maybe("de-confirm-no");
  const yes = maybe("de-confirm-yes");
  if (btn === null || overlay === null || no === null || yes === null) return;
  let timer: number | null = null;

  const close = () => {
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
    overlay.hidden = true;
    btn.focus();
  };
  const open = () => {
    if (body !== null) {
      body.textContent =
        `This removes "${getTitle()}" from the site. ` +
        `Anything in trash restores in one tap, for 30 days.`;
    }
    overlay.hidden = false;
    yes.disabled = true;
    // Compare against a deadline so a throttled tab still enables on time.
    const end = Date.now() + 3500;
    const tick = () => {
      const left = Math.max(0, end - Date.now());
      if (left <= 0) {
        if (timer !== null) window.clearInterval(timer);
        timer = null;
        yes.disabled = false;
        yes.textContent = "Move to trash";
        return;
      }
      yes.textContent = `Move to trash (${Math.max(1, Math.floor(left / 1000))})`;
    };
    tick();
    timer = window.setInterval(tick, 250);
    no.focus();
  };

  btn.addEventListener("click", open);
  no.addEventListener("click", close);
  overlay.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
      return;
    }
    // Trap Tab between the modal's two buttons.
    if (e.key === "Tab") {
      e.preventDefault();
      (document.activeElement === no ? yes : no).focus();
    }
  });
  yes.addEventListener("click", () => {
    if (yes.disabled) return;
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
    overlay.hidden = true;
    btn.disabled = true;
    setStatus(`Moving "${getTitle()}" to trash…`);
    void doDelete().catch((err: unknown) => {
      btn.disabled = false;
      if (btn.isConnected) setStatus(errorMessage(err), true);
    });
  });
}
