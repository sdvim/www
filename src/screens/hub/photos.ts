import mountains from "../photos/mountains.avif?url&no-inline";

export type Photo = { src: string; place: string; date: string };

export const photos: Photo[] = [{ src: mountains, place: "", date: "" }];
