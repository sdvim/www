export type Point = [number, number];
export type Quad = [Point, Point, Point, Point];

export function quadMatrix(width: number, height: number, quad: Quad) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = quad;
  const sumX = x0 - x1 + x2 - x3;
  const sumY = y0 - y1 + y2 - y3;
  const determinant = (x1 - x2) * (y3 - y2) - (x3 - x2) * (y1 - y2);
  const g = (sumX * (y3 - y2) - (x3 - x2) * sumY) / determinant;
  const h = ((x1 - x2) * sumY - sumX * (y1 - y2)) / determinant;
  const column = (x: number, y: number, w: number, size: number) =>
    [x / size, y / size, 0, w / size].map((n) => Number(n.toPrecision(6)));
  return `matrix3d(${[
    ...column(x1 - x0 + g * x1, y1 - y0 + g * y1, g, width),
    ...column(x3 - x0 + h * x3, y3 - y0 + h * y3, h, height),
    ...[0, 0, 1, 0],
    ...column(x0, y0, 1, 1),
  ]})`;
}
