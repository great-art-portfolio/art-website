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
