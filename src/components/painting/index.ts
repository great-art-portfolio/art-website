import { initInquiry } from "./inquiry";
import { initRoom } from "./room";
import { initAr } from "./viewer";
import { initAdmin, initPageShare, initBuy } from "./actions";
import { initLightbox } from "./lightbox";

// View Transitions don't re-run page scripts, so initDetail() runs
// immediately and on astro:page-load, guarded against wiring twice.

function initDetail() {
  initRoom();
  // Edit rooms check the latest saved size and photo before loading a model.
  if (document.getElementById("main")?.dataset.mode !== "edit") initAr();
  initAdmin();
  initPageShare();
  initBuy();
  initInquiry();
  initLightbox();
}
initDetail();
document.addEventListener("astro:page-load", initDetail);
