import json from "./renders.json?raw";

declare const RENDERS_VERSION: string;

export type Rendition = { src: string; width: number; height: number };
export type Diagram = {
  light: string;
  dark: string;
  width: number;
  height: number;
};
export type Box = [number, number, number, number];
export type Turn = {
  frame: [number, number];
  first: Box;
  last: Box;
  hero: Box;
  backdrop?: [Rendition, Rendition];
};

const versioned = (url: string) => `${url}?v=${RENDERS_VERSION}`;

const renders = JSON.parse(json, (_, value) =>
  typeof value === "string" ? versioned(value) : value,
);

export const getRenditions = (slug: string): [Rendition, Rendition] =>
  renders[slug];
export const getDiagram = (slug: string): Diagram | undefined =>
  renders[`${slug}-diagram`];
export const getTurn = (slug: string): Turn | undefined =>
  renders[`${slug}-transition`];
export const getClip = (slug: string) =>
  getTurn(slug) && versioned(`/renders/${slug}-transition`);
