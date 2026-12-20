const byName = (files: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(files).map(([path, svg]) => [
      path.replace(/^.*\/|\.svg$/g, ""),
      svg.trim(),
    ]),
  );

export const diagrams = byName(
  import.meta.glob("../assets/diagrams/*.svg", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
);

export const icons = byName(
  import.meta.glob("../assets/icons/*.svg", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
);
