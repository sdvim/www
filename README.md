# stevedv.com

Steve Della Valentina's portfolio: a home page and one page per project, built with Astro as static HTML and deployed by Cloudflare Pages.

## The 14 kB rule

Every page is complete in one response. The HTML document carries all of its CSS, SVG and JS inline and must be at most 14,000 bytes after gzip. Only images (`/renders/*`, `/head.webp`, `/thought.webp`) and favicons load afterwards.

`pnpm build` runs `astro check`, `astro build`, then `scripts/check-budget.mjs`. The check gzips every `dist/**/*.html` at level 9, prints raw, gzip and brotli sizes, and exits 1 if a page is over budget or links an external stylesheet or script. A breach fails the Cloudflare deploy.

## Commands

| Command        | Action                                      |
| -------------- | ------------------------------------------- |
| `pnpm install` | Install dependencies                        |
| `pnpm dev`     | Start the dev server                        |
| `pnpm build`   | Type-check, build to `dist/`, check budgets |
| `pnpm preview` | Serve `dist/`                               |

## Content and assets

- Copy and overview data: `src/data/projects.ts`. Pages are generated from it.
- `scripts/sync-assets.sh` pulls diagrams, icons, renders and `src/data/renders.json` from the hardware-renders repo into `src/assets/`, `public/` and `src/data/`.
