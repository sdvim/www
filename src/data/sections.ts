export const sectionLabels = {
  team: "Team",
  timeline: "Timeline",
  sources: "Sources",
  thoughts: "Thoughts",
} as const;

export type Section = keyof typeof sectionLabels;

export const isSection = (name: string): name is Section =>
  Object.hasOwn(sectionLabels, name);

export const sectionTitle = (title: string, section?: Section) =>
  section ? `${title} – ${sectionLabels[section]}` : title;

export const toggleHref = (page: string, section: Section, open?: Section) =>
  section === open ? page : `${page}/${section}`;
