import { replacePhoto, retryUrl, watchPhoto } from "../../lib/photo-source";

/** Offer a manual retry if the fallback image also failed. */
export function initPhoto() {
  const image = document.querySelector<HTMLImageElement>(
    "#photo-wrap picture img",
  );
  const error = document.getElementById("photo-error");
  const retry = error?.querySelector("button");
  if (!image || !error || !retry || image.dataset.recovery) return;
  const webp = image.src;
  watchPhoto(image, () => {
    error.hidden = false;
    retry.disabled = false;
  });
  image.addEventListener("load", () => {
    error.hidden = true;
    retry.disabled = false;
  });
  retry.addEventListener("click", () => {
    retry.disabled = true;
    replacePhoto(image, retryUrl(webp));
  });
}
