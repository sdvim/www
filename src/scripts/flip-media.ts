export function flipMedia(
  root: ParentNode,
  sheets: Iterable<CSSStyleSheet> = [],
) {
  const swap = (media: string) =>
    media.replace(/dark|light/, (scheme) =>
      scheme === "dark" ? "light" : "dark",
    );
  root
    .querySelectorAll<HTMLSourceElement | HTMLMetaElement>("[media]")
    .forEach((element) => (element.media = swap(element.media)));
  for (const { cssRules } of sheets) {
    for (const rule of cssRules) {
      if (rule instanceof CSSMediaRule)
        rule.media.mediaText = swap(rule.media.mediaText);
    }
  }
}
