// Signs and icons as drawings.
import { glyphs, type Shape } from "~/lib/glyphs";
import { type Hand, hands, hollow, points, swatch } from "~/lib/signs";

export const Glyph = ({ shape }: { shape: Shape }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d={glyphs[shape]} />
  </svg>
);

/** A margin sign, or a highlight's swatch. With a label it is read aloud, otherwise it is decoration. */
export function Sign({ kind, label }: { kind: string; label?: string }) {
  const honey = kind === "gold";
  const colour = honey || kind === "blue";
  return (
    <svg
      viewBox="0 0 24 24"
      className={"sign" + (colour ? ` swatch ${honey ? "honey" : "azure"}` : "")}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      {colour ? (
        <>
          <path className="ink" d={swatch.ink} />
          <circle className="glass" cx={12} cy={12} r={8.5} />
          <path className="air" d={swatch.air} />
        </>
      ) : kind === "…" ? (
        [5, 12, 19].map((cx) => <circle key={cx} className="point" cx={cx} cy={12} r={1.5} />)
      ) : (
        (Object.keys(hands) as Hand[]).map((hand) => {
          const p = points[hand][kind];
          return (
            <g key={hand} className={hand}>
              {hands[hand][kind]!.map((d) => (
                <path
                  key={d}
                  d={d}
                  pathLength={1}
                  className={hollow.includes(kind) ? "hollow" : undefined}
                />
              ))}
              {p && <circle className="point" cx={p[0]} cy={p[1]} r={p[2]} />}
            </g>
          );
        })
      )}
    </svg>
  );
}
