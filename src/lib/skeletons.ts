type Sizes = [phone: number | string, desktop?: number | string];

const px = (value: number | string) =>
  typeof value === "number" ? `${value}px` : value;
const pair = (name: string, [phone, desktop]: Sizes) =>
  `--${name}:${px(phone)};` +
  (desktop === undefined ? "" : `--${name.toUpperCase()}:${px(desktop)};`);

type Look = { width?: Sizes; top?: Sizes };
const block = (kind: string, height: Sizes, { width, top }: Look = {}) =>
  `<i class="${kind}" style="${pair("h", height)}${width ? pair("w", width) : ""}${top ? pair("t", top) : ""}"></i>`;
const bar = (height: number) => block("bar", [height]);
const box = (height: Sizes, look?: Look) => block("box", height, look);
const lines = (
  [phone, desktop]: [number, number],
  [phoneHeight, desktopHeight]: [number, number],
  look: Look = {},
) =>
  block(
    `lines${phone === 1 ? " one" : ""}`,
    [phoneHeight, desktopHeight],
    look,
  ).replace('style="', `style="--n:${phone};--N:${desktop};`);
const ad = (height: Sizes) =>
  `<i class="ad" style="${pair("h", height)}"><i></i></i>`;
const group = (kind: string, style: string, ...children: string[]) =>
  `<i class="${kind}" style="${style}">${children.join("")}</i>`;

export const skeletons: Record<string, string> = {
  "gem-techcrunch": [
    bar(68),
    ad([66, 250]),
    group(
      "pad hero-tint split end",
      "--p:16px;--P:16px;--h:524px;--H:322px;height:var(--h);padding-bottom:28px",
      lines([3, 2], [32, 38], { width: ["70%", "66%"], top: [257, 0] }),
      lines([2, 2], [22, 22], { width: ["58%", "27%"], top: [35, 0] }),
    ),
    group("pad", "--p:32px", lines([6, 6], [27, 27], { top: [48, 48] })),
  ].join(""),
  "gem-the-verge": [
    bar(50),
    ad([0, 280]),
    group(
      "pad",
      "--p:20px;--P:62px",
      lines([1, 1], [16, 16], { width: ["55%", "27%"], top: [30, 20] }),
      lines([4, 2], [26, 27], { top: [8, 8] }),
      lines([2, 2], [18, 18], { width: ["52%", "26%"], top: [12, 12] }),
      box([227, 467], { top: [70, 70] }),
      lines([6, 6], [29, 29], { top: [32, 32] }),
    ),
  ].join(""),
  "gem-wired": [
    bar(90),
    ad([157, 307]),
    group(
      "pad",
      "",
      box([32], { width: [116], top: [40] }),
      lines([3, 2], [40, 48], { top: [16, 16] }),
      lines([4, 2], [28, 28], { top: [14, 14] }),
      box([442, 485], { top: [40, 40] }),
    ),
  ].join(""),
  "look-and-talk-9to5google": [
    bar(48),
    ad([120]),
    group(
      "pad",
      "--p:16px",
      lines([3, 1], [22, 16], { width: ["72%", "96%"], top: [32, 34] }),
      lines([5, 3], [35, 42], { top: [21, 32] }),
      lines([1, 1], [24, 24], { width: ["76%", "53%"], top: [18, 18] }),
      box([170, 364], { top: [60, 34] }),
      lines([6, 6], [24, 27], { top: [32, 32] }),
    ),
  ].join(""),
  "look-and-talk-google-research": [
    bar(65),
    group(
      "pad",
      "--p:28px;--P:40px",
      lines([1, 1], [18, 18], { width: ["32%", "14%"], top: [59, 59] }),
      group(
        "split",
        "--t:22px",
        lines([3, 3], [34, 34], { width: ["100%", "56%"] }),
        box([207, 183], { width: ["100%", "37%"], top: [16, 0] }),
      ),
      lines([5, 4], [25, 25], { width: ["100%", "56%"], top: [32, -56] }),
      lines([1, 1], [18, 18], { width: ["28%", "12%"], top: [88, 88] }),
      lines([6, 6], [25, 25], { top: [70, 70] }),
    ),
  ].join(""),
};
