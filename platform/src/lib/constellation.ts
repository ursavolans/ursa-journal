// Where the stars of Connections stand. Each one is placed beside the stars it is linked to, with
// room for its words, and never moves when later ones are added after it.
import { scatter } from "./memories";

export type Point = { x: number; y: number };
type Box = { left: number; right: number; top: number; bottom: number };

/** Half the width of a star with its words, and the closest two stars may stand. */
const HALF = 78;
const CLEAR = { x: 164, y: 138 };
const TOP = 40;
/** The height a star takes below its centre: words, date and the button for hidden neighbours. */
export const BELOW = 128;

/** The words under a star. A link fades where it passes behind them. */
export const words = (p: Point): Box => ({
  left: p.x - 66,
  right: p.x + 66,
  top: p.y + 22,
  bottom: p.y + 88,
});

const rays = (p: Point): Box => ({
  left: p.x - 24,
  right: p.x + 24,
  top: p.y - 24,
  bottom: p.y + 20,
});

function crosses(a: Point, b: Point, box: Box) {
  let from = 0;
  let to = 1;
  for (const [start, step, low, high] of [
    [a.x, b.x - a.x, box.left, box.right],
    [a.y, b.y - a.y, box.top, box.bottom],
  ] as const) {
    if (!step) {
      if (start < low || start > high) return false;
      continue;
    }
    const near = (low - start) / step;
    const far = (high - start) / step;
    from = Math.max(from, Math.min(near, far));
    to = Math.min(to, Math.max(near, far));
  }
  return from < to;
}
const side = (a: Point, b: Point, c: Point) =>
  Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
const meet = (a: Point, b: Point, c: Point, d: Point) =>
  side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;

/** `links` holds pairs of indexes into `ids`. `middle` is the height of the first star. */
export function constellation(
  ids: string[],
  links: [number, number][],
  width: number,
  middle: number,
): Point[] {
  const w = Math.max(width, HALF * 2);
  const points: Point[] = [];
  const lines: [Point, Point][] = [];
  const inside = (x: number) => Math.min(w - HALF, Math.max(HALF, x));
  const free = (p: Point, room = 1) =>
    p.y >= TOP &&
    points.every(
      (o) => Math.abs(o.x - p.x) >= CLEAR.x * room || Math.abs(o.y - p.y) >= CLEAR.y * room,
    );

  ids.forEach((id, i) => {
    const near = links
      .filter((l) => l.includes(i) && l[0] + l[1] - i < i)
      .map(([a, b]) => points[a + b - i]!);
    const seed = scatter(id);
    let best: Point | null = null;

    if (near.length) {
      const hub = {
        x: near.reduce((s, p) => s + p.x, 0) / near.length,
        y: near.reduce((s, p) => s + p.y, 0) / near.length,
      };
      let least = Infinity;
      let found = 0;
      for (let r = 150; found < 70; r += 36) {
        const steps = Math.max(14, Math.round(r / 12));
        for (let k = 0; k < steps; k++) {
          const angle = ((k + (seed % 97) / 97) / steps) * Math.PI * 2;
          const p = { x: inside(hub.x + r * Math.cos(angle)), y: hub.y + r * Math.sin(angle) };
          if (!free(p)) continue;
          found++;
          const boxes = [...points, p].map(words);
          let cost = near.reduce((s, n) => s + Math.hypot(n.x - p.x, n.y - p.y), 0) / near.length;
          for (const n of near) {
            cost += 240 * boxes.filter((b) => crosses(n, p, b)).length;
            cost += 400 * points.filter((o) => o !== n && crosses(n, p, rays(o))).length;
            cost += 200 * lines.filter(([a, b]) => meet(a, b, n, p)).length;
          }
          for (const [a, b] of lines) {
            if (crosses(a, b, words(p))) cost += 240;
            if (crosses(a, b, rays(p))) cost += 400;
          }
          if (cost < least) {
            least = cost;
            best = p;
          }
        }
      }
    } else {
      // The first star, or one that begins another group: a little apart, as near the middle as it can.
      const shift = i ? ((seed % 100) / 100 - 0.5) * 120 : 0;
      for (let k = 0; !best; k++) {
        const y = middle + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 36;
        best =
          [0.5, 0.22, 0.78]
            .map((part) => ({ x: inside(w * part + shift), y }))
            .find(
              (p) => free(p, i ? 1.4 : 1) && !lines.some(([a, b]) => crosses(a, b, words(p))),
            ) ?? null;
      }
    }
    points.push(best!);
    for (const n of near) lines.push([n, best!]);
  });
  return points;
}
