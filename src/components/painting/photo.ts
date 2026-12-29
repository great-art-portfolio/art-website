import { replacePhoto, retryUrl } from "../../lib/photo-source";

/** A failed AVIF request does not make <picture> try its WebP fallback.
 * Only replace the responsive sources on failure, never a studio preview. */
export function initPhoto() {
  const image = document.querySelector<HTMLImageElement>(
    "#photo-wrap picture img",
  );
  const error = document.getElementById("photo-error");
  const retry = error?.querySelector("button");
  if (!image || !error || !retry || image.dataset.recovery) return;
  image.dataset.recovery = "1";
  const webp = image.src;
  const failed = () => {
    if (!image.isConnected || image.src.startsWith("blob:")) return;
    if (image.srcset && image.currentSrc !== webp) {
      replacePhoto(image, webp);
      return;
    }
    error.hidden = false;
    retry.disabled = false;
  };
  image.addEventListener("error", failed);
  image.addEventListener("load", () => {
    error.hidden = true;
    retry.disabled = false;
  });
  retry.addEventListener("click", () => {
    retry.disabled = true;
    replacePhoto(image, retryUrl(webp));
  });
  if (image.complete && !image.naturalWidth) failed();
}
