// Stars of Connections: room for the words, no crossing where it can be avoided, and fixed places.
import { expect, test } from "bun:test";
import { constellation } from "~/lib/constellation";

const ids = Array.from({ length: 40 }, (_, i) => `entry-${i}`);
/** Eight groups of five: a chain with one shortcut. */
const links = ids.flatMap((_, i): [number, number][] =>
  i % 5 === 0
    ? []
    : i % 5 === 3
      ? [
          [i - 1, i],
          [i - 3, i],
        ]
      : [[i - 1, i]],
);

test("stars keep apart and inside the page", () => {
  for (const width of [560, 712, 1000]) {
    const points = constellation(ids, links, width, 200);
    expect(points).toHaveLength(ids.length);
    for (const [i, p] of points.entries()) {
      expect(p.x).toBeGreaterThanOrEqual(78);
      expect(p.x).toBeLessThanOrEqual(width - 78);
      expect(p.y).toBeGreaterThanOrEqual(40);
      for (const o of points.slice(0, i))
        expect(Math.abs(o.x - p.x) >= 164 || Math.abs(o.y - p.y) >= 138).toBe(true);
    }
  }
});

test("a star keeps its place when its neighbours are revealed", () => {
  const few = constellation(
    ids.slice(0, 7),
    links.filter(([, b]) => b < 7),
    712,
    200,
  );
  expect(constellation(ids, links, 712, 200).slice(0, 7)).toEqual(few);
});

test("nothing linked, one star and a very narrow page still work", () => {
  expect(constellation([], [], 712, 200)).toEqual([]);
  expect(constellation(["a"], [], 712, 200)).toHaveLength(1);
  expect(
    constellation(
      ids.slice(0, 5),
      links.filter(([, b]) => b < 5),
      100,
      200,
    ),
  ).toHaveLength(5);
});
