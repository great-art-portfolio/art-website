import { pageMsg, readPageData } from "./data";

/** "View on your wall" AR viewer, rendered only when models exist. */
export function initAr() {
  const mount = document.getElementById("ar-mount");
  if (mount === null) return;
  const { glb, usdz, alt, title } = readPageData();
  if (glb === "" || mount.dataset.wiredSrc === glb) return;
  mount.dataset.wiredSrc = glb;
  const stage = document.getElementById("ar-stage");
  if (stage === null) return;
  const retry = mount.querySelector("#ar-retry");
  const build = () => {
    if (!stage.isConnected || stage.dataset.state === "loading") return;
    stage.dataset.state = "loading";
    void import("../../lib/painting-viewer")
      .then(({ mountViewer }) =>
        mountViewer(mount, stage, glb, usdz, alt, title, pageMsg),
      )
      .catch((err) => {
        if (!stage.isConnected) return;
        stage.dataset.state = "error";
        if (!retry) mount.hidden = true;
        void import("../../lib/report")
          .then(({ reportError }) => reportError("ar.preview", err, { glb }))
          .catch(() => {});
      });
  };
  retry?.addEventListener("click", build);
  // Wait until the middle of the painting comes into view. On short
  // screens the top edge peeks out below "Interested?" and moving to
  // open the form would start the 3D renderer during the inquiry.
  const threshold = 0.5;
  // Following the wall link from another browser is itself a visit.
  let active = location.hash === "#ar-mount";
  let visible = !("IntersectionObserver" in window);
  let started = false;
  const wake = new AbortController();
  const observer = visible
    ? null
    : new IntersectionObserver(
        (entries) => {
          visible = (entries.at(-1)?.intersectionRatio ?? 0) >= threshold;
          maybeBuild();
        },
        { threshold },
      );
  function stop() {
    observer?.disconnect();
    wake.abort();
  }
  function maybeBuild() {
    if (started || !active || !visible || !stage?.isConnected) return;
    // A scroll event can precede the observer's exit notification.
    const bounds = stage.getBoundingClientRect();
    const inView =
      Math.min(bounds.bottom, innerHeight) - Math.max(bounds.top, 0);
    if (inView < bounds.height * threshold) return;
    started = true;
    stop();
    build();
  }
  const activate = () => {
    active = true;
    maybeBuild();
  };
  for (const event of [
    "scroll",
    "pointermove",
    "pointerdown",
    "keydown",
    "touchstart",
  ]) {
    window.addEventListener(event, activate, {
      passive: true,
      once: true,
      signal: wake.signal,
    });
  }
  document.addEventListener("astro:before-swap", stop, {
    once: true,
    signal: wake.signal,
  });
  observer?.observe(stage);
}
