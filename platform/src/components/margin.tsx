// Staying with an entry on iPad and larger: later thoughts speak from the margin, and one entry
// leads to the next.
import { useMemo, useRef } from "react";
import type { Diary } from "~/data/diary";
import { clean, type Entry, type Note, quote } from "~/data/journal";
import { dated, opening, shortDated } from "~/lib/text";
import { openCommentActions, openPassage } from "./panels";
import { settle, stillness } from "./surface";

export function turnTo(diary: Diary, e: Entry, step: number, back: (() => void) | null) {
  diary.open(e, back);
  if (stillness().matches) return;
  document.querySelector("main")!.animate(
    [
      { opacity: 0, transform: `translateX(${step * 36}px)` },
      { opacity: 1, transform: "none" },
    ],
    { duration: 380, easing: settle },
  );
}

/** `data-from` carries where the passage begins: the sheet places each voice beside its line. */
export function Voices({ diary, beside }: { diary: Diary; beside: boolean }) {
  const { data, entries } = diary;
  const press = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const held = useRef(false);
  if (innerWidth <= 650) return null;
  const cancelPress = () => {
    if (!press.current) return;
    clearTimeout(press.current.timer);
    press.current = null;
  };
  const voice = (
    n: Note,
    key: string,
    className: string,
    text: string,
    date: string,
    act: () => void,
    onHold?: () => void,
  ) => (
    <button
      type="button"
      key={key}
      className={className}
      data-from={n.start}
      data-to={n.end}
      onClick={() => {
        if (held.current) {
          held.current = false;
          return;
        }
        act();
      }}
      onPointerDown={(ev) => {
        if (!onHold) return;
        held.current = false;
        cancelPress();
        const { clientX: x, clientY: y } = ev;
        press.current = {
          x,
          y,
          timer: setTimeout(() => {
            press.current = null;
            held.current = true;
            onHold();
          }, 500),
        };
      }}
      onPointerMove={(ev) => {
        if (!press.current) return;
        if (Math.hypot(ev.clientX - press.current.x, ev.clientY - press.current.y) > 10)
          cancelPress();
      }}
      onPointerUp={cancelPress}
      onPointerCancel={cancelPress}
      onContextMenu={onHold ? (ev) => ev.preventDefault() : undefined}
      onPointerEnter={() => diary.preview(n)}
      onFocus={() => diary.preview(n)}
      onPointerLeave={() => {
        cancelPress();
        diary.preview(diary.active);
      }}
      onBlur={() => diary.preview(diary.active)}
    >
      {!beside && <q>{clean(quote(data, n))}</q>}
      <span>{text}</span>
      <time>{date}</time>
    </button>
  );
  return [...data.notes]
    .sort((a, b) => a.start - b.start)
    .flatMap((n) => {
      const said = [];
      const last = n.comments?.at(-1);
      if (last) {
        const more = n.comments!.length > 1 ? ` · ${n.comments!.length}` : "";
        said.push(
          voice(
            n,
            `${n.id} said`,
            "voice",
            last.text,
            shortDated(last.date) + more,
            () => openPassage(diary, data, n, "comment"),
            () => openCommentActions(diary, data, n, last),
          ),
        );
      }
      for (const id of n.links || []) {
        const dest = entries.find((e) => e.id === id);
        if (!dest) continue;
        said.push(
          voice(
            n,
            `${n.id} ${id}`,
            "voice onward",
            opening(dest),
            "Continues " + shortDated(dest.date),
            () => turnTo(diary, dest, dest.date < data.date ? -1 : 1, diary.here()),
          ),
        );
      }
      return said;
    });
}

/** Neighbours follow the feed the entry was opened from. What is left out of it stays out. */
export function Turns({ diary }: { diary: Diary }) {
  const { data, entries, returnTo } = diary;
  const key = [
    data.id,
    data.date,
    data.time,
    entries.length,
    !!returnTo,
    diary.period,
    diary.query,
    diary.selection,
    diary.excluded,
  ].join("|");
  const near = useMemo(() => {
    if (!diary.known) return [];
    const open = (e: Entry) => (diary.returnTo ? diary.matches(e) : !diary.leftOut(e));
    const when = (e: Entry) => e.date + (e.time || "");
    const row = diary.entries
      .filter((e) => e === diary.data || (open(e) && !!(e.text.trim() || e.title || e.photo)))
      .sort((a, b) => when(a).localeCompare(when(b)));
    const at = row.indexOf(diary.data);
    return [
      { name: "Earlier", step: -1, e: row[at - 1] },
      { name: "Later", step: 1, e: row[at + 1] },
    ];
  }, [key, diary]);
  return (
    <nav id="turns" aria-label="Neighbouring entries">
      {near.map(
        ({ name, step, e }) =>
          e && (
            <button
              type="button"
              key={name}
              className={name.toLowerCase()}
              onClick={() => turnTo(diary, e, step, diary.returnTo)}
            >
              <time>
                {name} · {dated(e.date)}
              </time>
              <span>{opening(e)}</span>
            </button>
          ),
      )}
    </nav>
  );
}
