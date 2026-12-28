import type { Strings } from "../../i18n/en";
import { pageMessage } from "../../lib/page-data";

export function pageMsg(key: keyof Strings["paintingClient"]) {
  return pageMessage("main", key);
}
export function readPageData() {
  const pageData = document.getElementById("main")?.dataset;
  return {
    title: pageData?.title ?? "",
    priceCents: Number(pageData?.priceCents ?? "0"),
    glb: pageData?.glb ?? "",
    usdz: pageData?.usdz ?? "",
    alt: pageData?.alt ?? "",
    mdPath: pageData?.mdPath ?? "",
    labelPath: pageData?.labelPath,
    slug: pageData?.slug ?? "",
  };
}
export function say(el: HTMLElement, msg: string) {
  el.textContent = msg;
  if (typeof el.animate === "function") {
    el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
  }
}
