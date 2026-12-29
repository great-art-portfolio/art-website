/** Setting src alone leaves a responsive picture showing its old AVIF or
 * WebP candidate. Use the replacement for every viewport. */
export function replacePhoto(image: HTMLImageElement, src: string) {
  image
    .closest("picture")
    ?.querySelectorAll("source")
    .forEach((source) => source.remove());
  image.removeAttribute("srcset");
  image.removeAttribute("sizes");
  image.src = src;
}

export function retryUrl(src: string) {
  const url = new URL(src);
  if (url.protocol !== "blob:")
    url.searchParams.set("retry", String(Date.now()));
  return url.href;
}

/** A failed AVIF request does not make <picture> try its WebP fallback.
 * Check for errors that happened before the page scripts arrived too. */
export function watchPhoto(image: HTMLImageElement, unavailable?: () => void) {
  if (image.dataset.recovery) return;
  image.dataset.recovery = "1";
  const webp = image.src;
  const failed = () => {
    if (!image.isConnected || image.src.startsWith("blob:")) return;
    if (image.srcset && image.currentSrc !== webp) replacePhoto(image, webp);
    else unavailable?.();
  };
  image.addEventListener("error", failed);
  if (image.complete && !image.naturalWidth) failed();
}
