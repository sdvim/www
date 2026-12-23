const flight = (t, selector, page, release) =>
  new Promise((done) => {
    const shown = (element) => {
      let opacity = 1;
      for (let e = element; e; e = e.parentElement) {
        const style = getComputedStyle(e);
        if (style.visibility === "hidden" || style.display === "none") return 0;
        opacity *= +style.opacity;
      }
      return opacity > 0.02;
    };
    const layers = () => {
      const seen = [];
      for (const cell of document.querySelectorAll(
        `.grid a[href="${page}"] .diagram`,
      ))
        if (shown(cell)) seen.push("cell");
      for (const hero of document.querySelectorAll(".hero")) {
        const img = hero.querySelector(":scope > img");
        const video = hero.querySelector(".video");
        if (shown(hero.querySelector(":scope > .diagram"))) seen.push("svg");
        if (img.naturalWidth && shown(img)) seen.push("img");
        if (video?.readyState >= 2 && shown(video)) seen.push("video");
      }
      return seen.sort().join("+");
    };
    const start = performance.now();
    const rows = [];
    let moved = null;
    let previous = start;
    const step = (now) => {
      const flying = [...document.querySelectorAll("[data-fly]")]
        .flatMap((hero) => hero.getAnimations())
        .some((a) => a.playState === "running" && a.currentTime > 0);
      if (flying && moved === null) moved = Math.round(now - start);
      rows.push([
        Math.round(now - start),
        now - previous,
        layers(),
        !!document.querySelector(".hero .video")?.getAnimations().length,
      ]);
      previous = now;
      if (now - start < 1300) requestAnimationFrame(step);
      else {
        const deltas = rows
          .filter((r) => r[0] <= 1200)
          .slice(1)
          .map((r) => r[1]);
        const sorted = [...deltas].sort((x, y) => x - y);
        done({
          moved,
          video: rows.filter((r) => r[2] === "video").length,
          mixes: [...new Set(rows.map((r) => r[2]))],
          bad: rows
            .filter((r) => !r[3] && r[2].includes("+") && r[2] !== "img+svg")
            .map((r) => r[0] + "ms " + r[2]),
          mean: +(deltas.reduce((x, y) => x + y, 0) / deltas.length).toFixed(1),
          p95: +sorted[Math.floor(sorted.length * 0.95)].toFixed(1),
          worst: +sorted.at(-1).toFixed(1),
          dropped: deltas.filter((delta) => delta > 25).length,
        });
      }
    };
    t.tap(selector);
    if (release)
      setTimeout(() => fetch("/__rig/release", { method: "POST" }), +release);
    requestAnimationFrame(step);
  });

window.rigScenarios = {
  async turn(t) {
    const params = new URLSearchParams(location.search);
    const to = params.get("to") ?? "/essential/gem";
    const clips = () =>
      performance
        .getEntriesByType("resource")
        .filter((entry) => entry.name.includes("transition"))
        .map(
          (entry) =>
            `${entry.name.split("/").pop()} ${Math.round(entry.startTime)}-${Math.round(entry.responseEnd)}ms`,
        );
    await t.sleep(+(params.get("wait") ?? 3000));
    await t.log("clips before tap", clips());
    await t.log(
      "out",
      await flight(t, `.grid a[href="${to}"]`, to, params.get("release")),
    );
    await t.sleep(+(params.get("dwell") ?? 3000));
    await t.log("back", await flight(t, ".home-link", to));
    await t.log("clips", clips());
  },

  async trip(t) {
    const to =
      new URLSearchParams(location.search).get("to") ?? "/essential/gem";
    const stats = (deltas) => {
      const sorted = [...deltas].sort((a, b) => a - b);
      return {
        frames: deltas.length,
        mean: +(deltas.reduce((a, b) => a + b, 0) / deltas.length).toFixed(1),
        p95: +sorted[Math.floor(sorted.length * 0.95)].toFixed(1),
        worst: +sorted.at(-1).toFixed(1),
        over25ms: deltas.filter((delta) => delta > 25).length,
      };
    };
    await fetch(to);
    await t.sleep(500);
    await t.log("mark", "out");
    t.tap(`.grid a[href="${to}"]`);
    const out = t.frames(1200);
    await t.sleep(350);
    const video = document.querySelector(".video");
    if (video) {
      const { width, height } = video.getBoundingClientRect();
      const [w, h] = getComputedStyle(video).aspectRatio.split("/").map(Number);
      await t.log(
        "video mid-flight [w, h, h from aspect-ratio]",
        [width, height, (width * h) / w].map(Math.round),
      );
    }
    const outStats = stats(await out);
    await t.sleep(1300);
    await t.log("landed", t.hero());
    await t.log("mark", "back");
    t.tap(".home-link");
    const backStats = stats(await t.frames(1200));
    await t.sleep(1300);
    await t.log("frames", { out: outStats, back: backStats });
  },

  async links(t) {
    const via = new URLSearchParams(location.search).get("via");
    if (via) {
      t.tap(`a[href="${via}"]`);
      await t.sleep(1600);
    }
    const kinds =
      location.pathname === "/"
        ? { grid: ".grid a", list: ".list a", home: "nav .home-link" }
        : {
            home: "nav .home-link",
            dock: "nav div a",
            head: "nav > a:last-child",
            inline: "p a[aria-controls]",
          };
    let prevented = null;
    document.addEventListener("click", (event) => {
      prevented = event.defaultPrevented;
      const link = event.target.closest?.("a");
      if (link && link.origin !== location.origin) event.preventDefault();
    });
    const rows = [];
    for (const [kind, selector] of Object.entries(kinds)) {
      const count = document.querySelectorAll(selector).length;
      for (let i = 0; i < count; i++) {
        const link = document.querySelectorAll(selector)[i];
        const href = link.getAttribute("href") ?? "(none)";
        const [{ at, hit, ok }] = t.hitTest([link]);
        const before = location.pathname;
        prevented = null;
        t.tap(link);
        await t.sleep(1300);
        const after = location.pathname;
        rows.push(
          [
            kind,
            href,
            at,
            ok ? "link" : hit,
            prevented,
            after !== before ? "navigated " + after : "stayed",
          ].join(" | "),
        );
        if (after !== before) {
          history.back();
          await t.sleep(1300);
        }
      }
    }
    await t.log(
      `links ${location.pathname}${via ? " after in-app" : " direct"}`,
      rows,
    );
  },

  async nav(t) {
    const step = new URLSearchParams(location.search).get("step");
    const state = () => {
      const nav = document.querySelector("nav");
      const style = getComputedStyle(nav);
      return {
        path: location.pathname,
        opacity: style.opacity,
        visibility: style.visibility,
        links: [...nav.querySelectorAll("a")]
          .map(
            (a) =>
              (a.getAttribute("href") ?? "none") +
              (a.ariaCurrent ? ":current" : ""),
          )
          .join(" "),
        tops: ["main > .list", ".grid", "nav"].map((selector) =>
          Math.round(
            document.querySelector(selector)?.getBoundingClientRect().top ?? -1,
          ),
        ),
      };
    };
    if (!step) {
      sessionStorage.clear();
      location.replace("/?rig=nav&step=fresh");
      return new Promise(() => {});
    }
    if (step === "fresh") {
      await t.log("fresh home", state());
      await t.shot("fresh-home");
      t.tap('.grid a[href="/essential/gem"]');
      await t.sleep(1800);
      t.tap(".home-link");
      const samples = [];
      for (let i = 0; i < 12; i++) {
        await t.sleep(80);
        samples.push(
          state().opacity + "/" + document.querySelectorAll("nav div a").length,
        );
      }
      await t.sleep(1000);
      await t.log(
        "home after GEM, nav opacity/dock links every 80 ms",
        samples.join(" "),
      );
      await t.log("home after GEM", state());
      await t.shot("home-after-project");
      history.back();
      await t.sleep(1800);
      await t.log("Back", state());
      history.forward();
      await t.sleep(1800);
      await t.log("Forward", state());
      location.replace("/?rig=nav&step=reload");
      return new Promise(() => {});
    }
    await t.log("reloaded home", {
      ...state(),
      parsed: window.parsedNav,
      animations: document.querySelector("nav").getAnimations({ subtree: true })
        .length,
    });
    await t.shot("reloaded-home");
  },
};

document.addEventListener("DOMContentLoaded", () => {
  window.parsedNav = getComputedStyle(document.querySelector("nav")).opacity;
});
