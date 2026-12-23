const MAX_ZOOM = 2.5;

const measureSpan = ([a, b]: TouchList) =>
  Math.hypot(a!.clientX - b!.clientX, a!.clientY - b!.clientY);

export function onPinch(surface: HTMLElement) {
  let zoom = 1;
  let startZoom = 1;
  let startSpan = 1;

  surface.addEventListener(
    "touchstart",
    ({ touches }) => {
      if (touches.length !== 2) return;
      startZoom = zoom;
      startSpan = measureSpan(touches);
    },
    { passive: true },
  );

  surface.addEventListener(
    "touchmove",
    (event) => {
      const { touches, target } = event;
      if (touches.length !== 2) return;
      if (event.cancelable) event.preventDefault();
      const block = (target as Element).closest("article > *");
      if (!block) return;
      const y = (touches[0]!.clientY + touches[1]!.clientY) / 2;
      const before = block.getBoundingClientRect();
      const wanted = (startZoom * measureSpan(touches)) / startSpan;
      zoom = Math.min(MAX_ZOOM, Math.max(1, wanted));
      surface.style.setProperty("--zoom", `${zoom}`);
      const after = block.getBoundingClientRect();
      const grip = (y - before.y) / before.height;
      block.closest(".page")!.scrollTop += after.y + grip * after.height - y;
    },
    { passive: false },
  );
}
