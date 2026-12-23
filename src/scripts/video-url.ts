export function getVideoUrl(base: string, variant = "") {
  const tier = matchMedia("(width < 56.25em)").matches ? "-sm" : "";
  const format = navigator.vendor === "Apple Computer, Inc." ? "mp4" : "webm";
  const [path, version] = base.split("?");
  return `${path}${tier}${variant}.${format}?${version}`;
}
