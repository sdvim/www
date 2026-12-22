const OPEN_DWELL_MS = 80;
const CLOSE_GRACE_MS = 300;
const LINE_PX = 20;

const opensInline = matchMedia("(hover: hover) and (min-width: 900px)");

const articleCache = new Map<string, Promise<string>>();
function fetchArticle(path: string): Promise<string> {
  let pending = articleCache.get(path);
  if (!pending) {
    pending = fetch(path).then((response) =>
      response.ok ? response.text() : Promise.reject(response.status),
    );
    pending.catch(() => articleCache.delete(path));
    articleCache.set(path, pending);
  }
  return pending;
}

const findReader = () => document.querySelector<HTMLDialogElement>(".reader");
const findPressLink = (target: EventTarget | null) =>
  (target as Element | null)?.closest?.<HTMLAnchorElement>("[data-reader]");

let wanted: HTMLAnchorElement | undefined;
let timer: ReturnType<typeof setTimeout>;

async function openReader(link: HTMLAnchorElement) {
  wanted = link;
  const html = await fetchArticle(link.dataset.reader!);
  const reader = findReader();
  if (wanted !== link || !link.isConnected || !reader) return;
  const page = reader.querySelector(".page")!;
  if (reader.dataset.article !== link.dataset.reader) {
    reader.dataset.article = link.dataset.reader;
    page.innerHTML = html;
    page.scrollTop = 0;
    const address = reader.querySelector("a")!;
    address.href = link.href;
    address.textContent = link.hostname.replace(/^www\./, "");
  }
  if (reader.open) return;
  if (opensInline.matches) reader.open = true;
  else reader.showModal();
}

export function closeReader(): boolean {
  clearTimeout(timer);
  wanted = undefined;
  const reader = findReader();
  if (!reader?.open) return false;
  reader.querySelectorAll("video").forEach((video) => video.pause());
  reader.close();
  return true;
}

export function installReader() {
  addEventListener("pointerover", ({ target, pointerType }) => {
    if (pointerType !== "mouse" || !opensInline.matches) return;
    const link = findPressLink(target);
    clearTimeout(timer);
    if (link) {
      fetchArticle(link.dataset.reader!).catch(() => {});
      timer = setTimeout(() => openReader(link).catch(() => {}), OPEN_DWELL_MS);
    } else if (!(target as Element).closest(".reader")) {
      timer = setTimeout(closeReader, CLOSE_GRACE_MS);
    }
  });
  document.documentElement.addEventListener("pointerleave", () => {
    if (opensInline.matches) closeReader();
  });

  addEventListener(
    "wheel",
    (event) => {
      const reader = findReader();
      if (!reader?.open || !findPressLink(event.target)) return;
      event.preventDefault();
      const page = reader.querySelector(".page")!;
      const unit = [1, LINE_PX, page.clientHeight][event.deltaMode]!;
      page.scrollTop += event.deltaY * unit;
    },
    { passive: false },
  );

  addEventListener("click", (event) => {
    if ((event.target as Element).closest(".reader button")) closeReader();
    const link = findPressLink(event.target);
    if (!link || opensInline.matches || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    openReader(link).catch(() => location.assign(link.href));
  });
}
