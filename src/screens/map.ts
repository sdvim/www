export type Point = { latitude: number; longitude: number };

const TILE_SIZE = 512;
const MAX_ZOOM = 11;
const WIDTH = 640;
const HEIGHT = 900;
const MARGIN = 130;

function project({ latitude, longitude }: Point, zoom: number) {
  const size = TILE_SIZE * 2 ** zoom;
  const angle = (latitude * Math.PI) / 180;
  return {
    x: ((longitude + 180) / 360) * size,
    y: ((1 - Math.asinh(Math.tan(angle)) / Math.PI) / 2) * size,
  };
}

function frame(points: Point[]) {
  for (let zoom = MAX_ZOOM; ; zoom--) {
    const spots = points.map((point) => project(point, zoom));
    const xs = spots.map(({ x }) => x);
    const ys = spots.map(({ y }) => y);
    const [left, right] = [Math.min(...xs), Math.max(...xs)];
    const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
    const fits =
      right - left <= WIDTH - 2 * MARGIN && bottom - top <= HEIGHT - 2 * MARGIN;
    if (!fits) continue;
    const x = (left + right - WIDTH) / 2;
    const y = (top + bottom - HEIGHT) / 2;
    return {
      zoom,
      corner: { x, y },
      pins: spots.map((spot) => ({ x: spot.x - x, y: spot.y - y })),
    };
  }
}

const range = (start: number, end: number) => {
  const first = Math.floor(start / TILE_SIZE);
  const count = Math.floor(end / TILE_SIZE) - first + 1;
  return Array.from({ length: count }, (_, i) => first + i);
};

export function drawMap(points: Point[]) {
  const { zoom, corner, pins } = frame(points);
  const tiles = range(corner.y, corner.y + HEIGHT).flatMap((row) =>
    range(corner.x, corner.x + WIDTH).map((column) => ({
      src: `https://tile.openstreetmap.org/${zoom}/${column}/${row}.png`,
      x: column * TILE_SIZE - corner.x,
      y: row * TILE_SIZE - corner.y,
    })),
  );
  return { tiles, pins };
}
