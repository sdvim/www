import type { Quad } from "../lib/homography";
import json from "./renders.json?raw";

declare const RENDERS_VERSION: string;

export type Rendition = { src: string; width: number; height: number };
export type Renditions = [Rendition, Rendition];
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
  backdrop?: Renditions;
};

export type Screen = {
  frame: [number, number];
  quad: Quad;
  lcd: [number, number];
};

const versioned = (url: string) => `${url}?v=${RENDERS_VERSION}`;

const renders = JSON.parse(json, (_, value) =>
  typeof value === "string" ? versioned(value) : value,
);

export const getRenditions = (slug: string): Renditions => renders[slug];
export const getDarkRenditions = (slug: string): Renditions | undefined =>
  renders[`${slug}-dark`];
export const getDarkBackdrop = (slug: string): Renditions | undefined =>
  renders[`${slug}-dark-backdrop`];
export const getDiagram = (slug: string): Diagram | undefined =>
  renders[`${slug}-diagram`];
export const getTurn = (slug: string): Turn | undefined =>
  renders[`${slug}-transition`];
export const getScreen = (slug: string): Screen | undefined =>
  renders[`${slug}-screen`];
export const getMonitor = (slug: string): Renditions | undefined =>
  renders[`${slug}-monitor-dark`];
export const getLights = (slug: string) => versioned(`/renders/${slug}-lights`);
export const getClip = (slug: string) =>
  getTurn(slug) && versioned(`/renders/${slug}-transition`);
