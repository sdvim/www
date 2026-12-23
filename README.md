# stevedv.com

Steve Della Valentina's portfolio: a home page and one page per project, built with Astro as static HTML and deployed by Cloudflare Pages.

## The 14 kB rule

Every page renders from one response. The HTML document carries its CSS, SVG and JS inline and must be at most 14,000 bytes after gzip. Only images and clips (`/renders/*`, `/head.webp`, `/thought.webp`, `/bulb.webp`), the press window's code (`/_astro/press-window-<hash>.js`), press media and icons load afterwards.

`pnpm build` runs `astro check`, `astro build`, then `scripts/check-budget.mjs`. The check gzips every `dist/**/*.html` at level 9, prints raw and gzip sizes, and exits 1 if a page is over budget or links or statically imports an external stylesheet or script. A breach fails the Cloudflare deploy.

## Commands

| Command        | Action                                      |
| -------------- | ------------------------------------------- |
| `pnpm install` | Install dependencies                        |
| `pnpm dev`     | Start the dev server                        |
| `pnpm build`   | Type-check, build to `dist/`, check budgets |
| `pnpm preview` | Serve `dist/`                               |

`pnpm check:site` serves `dist/` on port 4391 and drives headless Chrome over the DevTools protocol. It checks routing and history, the press window (loading, tabs, wheel, touch, history, browser bar colours), that a pinch enlarges only the open article, that the bulb switches the light, section URLs, one artwork per frame during every turn, that the GEM turns play their clip, that painted frames (screencast) do not jump at either landing, that reduced motion fetches no clips, that home and projects share their rows, dark heroes, and overview spacing, and exits 1 on any failure (set `CHROME` to point at another Chrome binary).

`node scripts/safari-rig.mjs <path> <scenario>…` serves `dist/` on port 4391, opens the path in iOS Simulator Safari (`RIG_DEVICE=<udid>`, default `booted`) and runs each scenario from `scripts/safari-scenarios.js` (`turn`, `trip`, `links`, `nav`), injected only into the rig's responses and never into `dist/`.
Scenarios tap real elements, measure (boxes, hit tests, frame times) and print results; `t.shot(label)` saves a `simctl` screenshot to `RIG_SHOTS` (default `.`); `RIG_ROOT` serves another build. `RIG_MEDIA_DELAY=<ms>` and `RIG_MEDIA_KBPS=<kbit/s>` slow video responses; `RIG_MEDIA_HOLD=1` holds them until a scenario POSTs `/__rig/release`.

## Content and assets

- Copy and overview data: `src/data/projects.ts`. Pages are generated from it: `/<company>/<project>`, plus `/team`, `/timeline` and `/thoughts` where a project has them. `dockOnly: true` keeps a project off home.
- Press: `src/press/<slug>.md` holds a local copy of each article and `public/press/<slug>/` its media and the site's favicon (`icon.webp`), in Git LFS. Pages list slugs under `press`; `<press-browser>` (`press-browser.ts`) fetches `/press/<slug>` on demand and shows a project's articles as tabs of one window. The pages sit in a scroll-snap track, so a swipe is a native scroll and the tab, address and history follow the scroll position. The tab highlight is one background that moves with it; a tab click jumps. `public/_headers` keeps `/press/*` out of search.
- Press code: `press-window.ts` holds the window's elements, `popup.css` and `press.css`. It builds as a worker (`?worker&url`) because a plain `import()` would share chunks with the inlined script. `press.ts` loads it when the page is idle after load, on pages with press links. A tap before then waits for it; if it fails to load, the tap follows the link.
- Window look: `press-window.ts` sets `data-browser` (`safari`, else `chrome`) and `data-os` (`mac`, `ios`, else `other`) on the root; `press.css` lays the same buttons, address and tabs out like that browser. The wide Chrome bar shows the full address after a faded `reader:https://`; the others show the site. The red or × button closes, the green or arrow button opens the original in a new tab.
- Pinch: the page never zooms. In an article `pinch.ts` sets `--zoom`, so the text grows and wraps, and a sideways swipe still changes tabs.
- Popup: `<pop-up>` (`src/scripts/pop-up.ts`, `src/styles/popup.css`) wraps any `<dialog class="popup fade away">`. `show(source, prepare)` lays the dialog out hidden, awaits `prepare()` and opens it from `source`; with a mouse on a wide screen it covers the media area, elsewhere it is modal with one history entry holding `source.id`. It closes into the source it opened from. Set `source` to move the history entry only; `close()`, Escape, back, a pull down (`pull.ts`) or a `<form method="dialog">` close it.
- Surfaces: `--bg` is the page, `--raised` anything that opens over it. The `theme-color` tags in `Base.astro` repeat `--bg`; `pnpm check:site` fails if they differ.
- Scrim: `--scrim` on the root dims the page and mixes the root background with it. Safari 26+ tints its bars from that background, unless a `position: fixed` element touches the edge, so the modal popup is absolute; `scrim.ts` copies it to `theme-color` for other browsers. During a page fade the root background fades at the same pace, so the bars match the page.
- Client behaviour: `src/scripts/site.ts` wires the events; `router.ts` picks what changes, `page.ts` swaps the page, `flight.ts` flies the device between a home cell and its project. Astro bundles them into one script, inlined into every page. Scripts set state and measured numbers; `src/styles/` decides how each state looks and moves.
- Light switch: `isDarkRoom: true` gives a project a black page in dark mode and a bulb beside the head. The switch is instant, like a light; only the bulb growing in is animated. `light.ts` swaps `light` and `dark` in every `media` (the style rule, `<source>`, `theme-color`), so the choice covers all pages until a reload. Query the theme with `isDark()`.
- Live screens: `<slug-screen>` elements (`src/screens/`) draw a working UI over the render's display. The page ships only an empty element; `screens.ts` imports the page's UI when it is idle after load, and the render stays as it is until the UI is ready or if anything fails. `LiveScreen` (`live-screen.ts`) idles, plays a demo, and hands over to the visitor on any input; 10 s without input hands it back.
- `<nest-hub-aqi-screen>`: a slider under the device sets the reading and "Live" restores the real one. The report closes with a swipe from the left. `/sources` lists where the data comes from.
- `<gem-screen>` follows the prototype at gem.stevedv.com: lock, home, Spotify, Mail and Calendar. Camera and Instagram do not open, and Spotify makes no sound. `waves.avif` holds 52 blurred wallpaper frames of 54×14, one per second, cross-faded on a canvas.
- Blending: `quadMatrix` maps the UI (`lcd` in `renders.json`) onto the display's corners. On the Nest Hub, a text-free plate rendered in Blender covers the clock baked into the render. The filters, and the GEM's glare in light mode, were fitted by comparing the live UI, set to the render's own time and reading, with the render.
- Live air: `functions/nearby-air.ts` is a Cloudflare Pages Function. It rounds the visitor's edge location to 0.1° and returns the three nearest AirNow stations within 100 km (hourly file, no key, cached for 1 hour) and 25 hours of Open-Meteo forecast (cached for 8 hours). Without a station nearby the report shows the modelled reading at the visitor's place; the slider then uses Salt Lake City's stations. Without the function the screen shows the render's own values. Run it locally with `pnpm build && wrangler pages dev dist`.
- Station map: `src/screens/map.ts` fits the stations on OpenStreetMap tiles, which load only when the report opens. The credit must stay visible.
- Screen font: `node scripts/subset-font.mjs` (needs `hb-shape`) writes the 6 KB `google-sans.woff2` (OFL, from Google Fonts). It holds only the characters, weights and kerning pairs of the strings in `uses`; add new copy there and rerun it.
- Turn clips: `/renders/<slug>-transition{-sm}{-dark}{-rev}.{webm|mp4}`. Pages carry the base path and version in `data-clip`; `src/scripts/preload.ts` adds the rest, with `-sm` below 900px. Phones preload every clip on home; with a mouse, `src/scripts/link-intent.ts` reports a link after an 80 ms hover, focus or press, and `preload.ts` preloads that page, its images and its clip. An optional `backdrop` in `renders.json` fades in place behind the flying hero.
- Dark heroes: a `<slug>-dark` key in `renders.json` (and `<slug>-dark-backdrop`), shaped like `<slug>`, adds a dark source to the hero. `Render.astro` writes the `<picture>`; without the key one render serves both schemes.
- Phone layout: home and every project share the same rows, so the title, paragraph and rows below keep one position. The text reserves its lines and the art takes the height that is left.
- `src/data/renders.ts` types `renders.json` and appends `?v=<hash>` to every `/renders/*` URL. `astro.config.mjs` hashes `public/renders` at build time, so `public/_headers` can cache renders for a year; other media gets a day.
- Link previews: `/og/<slug>.jpg` and `/og/home.jpg`, 1200×630, built from the renders by `scripts/sync-assets.sh`. Section pages are canonical to their project page.
- `scripts/sync-assets.sh` pulls diagrams, icons, renders and `src/data/renders.json` from the hardware-renders repo into `src/assets/`, `public/` and `src/data/`.
