import type { MarkdownInstance } from "astro";

type Article = MarkdownInstance<{
  site: string;
  title: string;
  author: string;
  date: string;
  url: string;
}>;

export const articles = Object.fromEntries(
  Object.entries(
    import.meta.glob<Article>("../press/*.md", { eager: true }),
  ).map(([path, article]) => [path.replace(/^.*\/|\.md$/g, ""), article]),
);
