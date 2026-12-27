// The marks for a chosen passage. It stands above the passage, or below it when there is no room.
import { useLayoutEffect, useRef } from "react";
import type { Diary } from "~/data/diary";
import { icons } from "~/lib/text";
import { labels } from "~/lib/signs";
import { Sign } from "./marks";
import { openFormat, openPassage } from "./panels";

export function Palette({ diary }: { diary: Diary }) {
  const root = useRef<HTMLDivElement>(null);
  const shown = useRef(false);
  const { palette } = diary;
  const note = palette?.note;

  useLayoutEffect(() => {
    const el = root.current!;
    const opening = !shown.current;
    shown.current = !!palette?.open;
    if (!palette || !palette.open) {
      el.classList.add("resting");
      return;
    }
    const { anchor } = palette;
    if (opening) el.classList.add("resting");
    const { offsetWidth: width, offsetHeight: height } = el;
    const center = anchor.left + anchor.width / 2;
    const left = Math.max(6, Math.min(innerWidth - width - 6, center - width / 2));
    const below = anchor.top < height + 12;
    el.classList.toggle("below", below);
    el.style.left = left + "px";
    el.style.top = (below ? anchor.bottom + 8 : anchor.top - height - 8) + "px";
    el.style.setProperty("--origin", Math.max(12, Math.min(width - 12, center - left)) + "px");
    if (opening) {
      el.getBoundingClientRect(); // the starting point of the transition
      el.classList.remove("resting");
    }
    const y = scrollY;
    const scrolled = () => scrollY !== y && diary.hide();
    addEventListener("scroll", scrolled);
    return () => removeEventListener("scroll", scrolled);
  }, [palette, diary]);

  function choose(kind: string) {
    const { data, surface } = diary;
    surface.select(note!.end);
    diary.hide();
    if (kind === "comment" || kind === "link") return openPassage(diary, data, note!, kind);
    diary.toggle(note!, kind);
    if (kind === "↗" && note!.sign === kind) openPassage(diary, data, note!, kind);
  }
  return (
    <div
      id="palette"
      role="toolbar"
      aria-label="Mark selection"
      ref={root}
      hidden={!palette}
      onPointerDown={(e) => e.preventDefault()}
    >
      {note && (
        <>
          {Object.entries(labels).map(([kind, name]) => (
            <button
              type="button"
              key={kind}
              aria-label={name}
              aria-pressed={
                icons(note).includes(kind) ||
                (kind === "under" && !!note.under) ||
                note.color === kind
              }
              onClick={() => choose(kind)}
            >
              <Sign kind={kind} />
              <span>{name}</span>
            </button>
          ))}
          <button type="button" aria-label="Format" onClick={() => openFormat(diary, note)}>
            <b>Aa</b>
            <span>Format</span>
          </button>
        </>
      )}
    </div>
  );
}
