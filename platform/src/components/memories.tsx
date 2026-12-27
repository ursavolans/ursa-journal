// Overview: one phrase and one photograph stand for a month, and a day opens from there.
// Everything is readable at rest. Motion only shows where a memory comes from and where it goes.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Diary } from "~/data/diary";
import type { Entry } from "~/data/journal";
import { longDay, phrases } from "~/lib/memories";
import { dated, longDate, type Sentence } from "~/lib/text";
import { Glyph } from "./marks";
import { settle, stillness } from "./surface";
import { Words } from "./words";

type Lifted = { copy: HTMLElement; r: DOMRect; size: number };
type MemorySlot = {
  key: string;
  group: Entry[];
  dated: boolean;
  phrases: Sentence[];
  photos: Entry[];
};
type MemoryHandle = {
  body: HTMLDivElement | null;
  phrase: HTMLButtonElement | null;
  window: HTMLButtonElement | null;
  phrases: Sentence[];
  photos: Entry[];
  swap: (turn: number) => void;
};

export type OverviewHandle = { shuffle: () => void };

export function Overview({
  diary,
  rows,
  handleRef,
}: {
  diary: Diary;
  rows: Entry[];
  handleRef: React.MutableRefObject<OverviewHandle | null>;
}) {
  const { period, selection } = diary;
  const near = period.length > 4;
  const handles = useRef(new Map<string, MemoryHandle>());
  const [baseTurn, setBaseTurn] = useState(diary.shuffle);
  const [turns, setTurns] = useState<Record<string, number>>({});

  const groups = useMemo(() => {
    const map = new Map<string, Entry[]>();
    for (const e of rows) {
      const key = e.date.slice(0, near ? 10 : 7);
      const list = map.get(key);
      if (list) list.push(e);
      else map.set(key, [e]);
    }
    return [...map.entries()];
  }, [rows, near]);

  // Reset per-slot turns when the feed changes (e.g. period or filters).
  const feedKey = diary.feedKey;
  const prevFeedKey = useRef(feedKey);
  if (prevFeedKey.current !== feedKey) {
    prevFeedKey.current = feedKey;
    setBaseTurn(diary.shuffle);
    if (Object.keys(turns).length) setTurns({});
  }

  useLayoutEffect(() => {
    handleRef.current = {
      shuffle: () => {
        diary.shuffle++;
        const turn = diary.shuffle;
        const mark = document.querySelector("#browse .shuffle");
        if (!stillness().matches)
          mark?.firstElementChild?.animate(
            [{ transform: "none" }, { transform: "rotate(180deg)" }],
            { duration: 620, easing: settle },
          );
        const items = [...handles.current.values()].filter((h) => h.body?.isConnected);
        const seen: MemoryHandle[] = [];
        const above: MemoryHandle[] = [];
        const below: MemoryHandle[] = [];
        for (const item of items) {
          const r = item.body!.getBoundingClientRect();
          (r.bottom < 0 ? above : r.top > innerHeight ? below : seen).push(item);
        }
        const anchor = seen[0]?.body;
        const top = anchor?.getBoundingClientRect().top ?? 0;
        if (above.length || below.length) {
          flushSync(() => {
            for (const item of [...above, ...below]) item.swap(turn);
          });
        }
        if (anchor) scrollBy(0, anchor.getBoundingClientRect().top - top);
        if (stillness().matches) {
          for (const item of seen) item.swap(turn);
          return;
        }
        seen.forEach((item, i) => {
          const wait = i * 50;
          const words = item.phrases.length > 1 ? item.phrase : null;
          const photo = item.photos.length > 1 ? item.window : null;
          const parts = [words, photo].filter((x): x is HTMLButtonElement => !!x);
          if (!parts.length) return;
          const out = parts.map((node) =>
            node.animate(
              [
                { opacity: 1, transform: "none" },
                { opacity: 0, transform: "translateY(-10px)" },
              ],
              { duration: 180, delay: wait, easing: "ease-in", fill: "forwards" },
            ),
          );
          Promise.all(out.map((a) => a.finished))
            .then(() => {
              if (!item.body?.isConnected) return;
              const before = item.body.offsetHeight;
              if (turn === diary.shuffle) flushSync(() => item.swap(turn));
              const after = item.body.offsetHeight;
              out.forEach((a) => a.cancel());
              if (before !== after)
                item.body.animate([{ height: before + "px" }, { height: after + "px" }], {
                  duration: 460,
                  easing: settle,
                });
              if (words) {
                focusIn(words);
                sweep(words, 260);
              }
              if (photo) focusIn(photo, 0, true);
            })
            .catch(() => {});
        });
      },
    };
    return () => {
      handleRef.current = null;
    };
  }, [diary, handleRef]);

  useLayoutEffect(() => {
    const fresh = diary.arriving;
    diary.arriving = false;
    const stop = fresh ? focusOnSight() : undefined;
    drift();
    return stop;
  }, [diary, feedKey]);

  useEffect(() => {
    let drifting = 0;
    const onMove = () => {
      drifting ||= requestAnimationFrame(() => {
        drifting = 0;
        drift();
      });
    };
    addEventListener("scroll", onMove, { passive: true });
    addEventListener("resize", onMove);
    return () => {
      removeEventListener("scroll", onMove);
      removeEventListener("resize", onMove);
      if (drifting) cancelAnimationFrame(drifting);
    };
  }, []);

  const openMemory = (e: Entry, f: Sentence | null, source: HTMLElement) => {
    const restore = diary.feedHere();
    const from = lift(source);
    diary.open(e, () => {
      restore();
      recognise(e, f);
    });
    if (f) {
      const [line] = diary.surface.rects(f.start, f.end);
      if (line) scrollBy(0, Math.max(0, line.top - innerHeight * 0.36));
    }
    land(diary, from, f);
  };

  let closerHeading = "";
  if (near) {
    const [from, to] = period.split("/") as [string, string?];
    const dayFmt: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", year: "numeric" };
    closerHeading = longDate(
      (from + "-01").slice(0, 10),
      from.length === 7 ? { month: "long", year: "numeric" } : dayFmt,
    );
    if (to) closerHeading += " – " + longDate(to, dayFmt);
  }

  let lastYear = "";
  return (
    <>
      {near && (
        <div className="closer">
          <button
            type="button"
            onClick={() => {
              const back = diary.cameFrom;
              diary.cameFrom = null;
              diary.period = back?.period || "";
              diary.feed(back?.offset || 0);
              const browse = document.querySelector("#browse");
              if (browse && !stillness().matches)
                browse.animate([{ opacity: 0.2 }, { opacity: 1 }], {
                  duration: 320,
                  easing: "ease-out",
                });
            }}
          >
            ← {diary.cameFrom?.period || "All years"}
          </button>
          <h2>{closerHeading}</h2>
        </div>
      )}
      {!near && <Bookmarks diary={diary} rows={rows} />}
      {groups.map(([key, group]) => {
        const showYear = !near && lastYear !== key.slice(0, 4);
        if (showYear) lastYear = key.slice(0, 4);
        const dateKey = (key + "-01").slice(0, 10);
        return (
          <div key={key} style={{ display: "contents" }}>
            {showYear && (
              <h2 className="year">
                <span>{lastYear}</span>
              </h2>
            )}
            <section className="memory">
              {near ? (
                <>
                  <div className="moment">
                    <strong>{longDate(dateKey, { weekday: "long" })}</strong>
                    <small>{longDay(group[0]!)}</small>
                  </div>
                  <div className="days">
                    {group.map((e) => {
                      const slotKey = `${key}:${e.id}`;
                      const slot: MemorySlot = {
                        key: slotKey,
                        group: [e],
                        dated: false,
                        phrases: phrases([e], selection),
                        photos: e.photo ? [e] : [],
                      };
                      return (
                        <Recollection
                          key={slotKey}
                          slot={slot}
                          turn={turns[slotKey] ?? baseTurn}
                          onSwap={(t) => setTurns((prev) => ({ ...prev, [slotKey]: t }))}
                          handles={handles.current}
                          onOpen={openMemory}
                        />
                      );
                    })}
                  </div>
                </>
              ) : (
                <>
                  <MonthButton
                    diary={diary}
                    monthKey={key}
                    name={longDate(dateKey, { month: "long" })}
                    count={group.length}
                  />
                  <Recollection
                    slot={{
                      key,
                      group,
                      dated: true,
                      phrases: phrases(group, selection),
                      photos: group.filter((e) => e.photo),
                    }}
                    turn={turns[key] ?? baseTurn}
                    onSwap={(t) => setTurns((prev) => ({ ...prev, [key]: t }))}
                    handles={handles.current}
                    onOpen={openMemory}
                  />
                </>
              )}
            </section>
          </div>
        );
      })}
    </>
  );
}

/** Entries laid aside to come back to. They stay in their months as well. */
function Bookmarks({ diary, rows }: { diary: Diary; rows: Entry[] }) {
  const kept = rows.filter((e) => e.keep);
  if (!kept.length) return null;
  return (
    <section className="bookmarks" aria-label="Bookmarks">
      <h2>Bookmarks</h2>
      <ul>
        {kept.map((e) => (
          <li key={e.id}>
            <button
              type="button"
              className="bookmark"
              onClick={() => diary.open(e, diary.feedHere())}
            >
              <time>{dated(e.date)}</time>
              <span>{e.title || e.text.trim().slice(0, 160) || "Blank sheet"}</span>
            </button>
            <button
              type="button"
              className="unmark"
              aria-label="Remove bookmark"
              title="Remove bookmark"
              onClick={() => diary.change({ keep: false }, e)}
            >
              <Glyph shape="keep" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function MonthButton({
  diary,
  monthKey,
  name,
  count,
}: {
  diary: Diary;
  monthKey: string;
  name: string;
  count: number;
}) {
  const strongRef = useRef<HTMLElement>(null);
  return (
    <button
      type="button"
      className="moment"
      onClick={() => {
        const from = strongRef.current ? lift(strongRef.current) : null;
        diary.cameFrom = { period: diary.period, offset: scrollY };
        diary.period = monthKey;
        diary.arriving = true;
        diary.feed();
        fly(from, document.querySelector<HTMLElement>(".closer h2"));
      }}
    >
      <strong ref={strongRef}>{name}</strong>
      <small>
        {count}
        {count === 1 ? " entry" : " entries"} ›
      </small>
    </button>
  );
}

function Recollection({
  slot,
  turn,
  onSwap,
  handles,
  onOpen,
}: {
  slot: MemorySlot;
  turn: number;
  onSwap: (t: number) => void;
  handles: Map<string, MemoryHandle>;
  onOpen: (e: Entry, f: Sentence | null, source: HTMLElement) => void;
}) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const phraseRef = useRef<HTMLButtonElement>(null);
  const wordsRef = useRef<HTMLSpanElement>(null);
  const windowRef = useRef<HTMLButtonElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);

  const shown = slot.phrases.length ? slot.phrases[turn % slot.phrases.length]! : null;
  const pictured = slot.photos.length ? slot.photos[turn % slot.photos.length]! : null;

  useLayoutEffect(() => {
    handles.set(slot.key, {
      body: bodyRef.current,
      phrase: phraseRef.current,
      window: windowRef.current,
      phrases: slot.phrases,
      photos: slot.photos,
      swap: onSwap,
    });
    return () => {
      handles.delete(slot.key);
    };
  });

  return (
    <div className="recollection" ref={bodyRef}>
      {pictured && (
        <button
          type="button"
          className="window-photo"
          ref={windowRef}
          aria-label={"Photograph · " + longDay(pictured)}
          data-entry={pictured.id}
          onClick={() => imgRef.current && onOpen(pictured, null, imgRef.current)}
        >
          <img ref={imgRef} src={pictured.photo!} alt="" />
        </button>
      )}
      {shown && (
        <button
          type="button"
          className="phrase"
          ref={phraseRef}
          data-entry={shown.e.id}
          data-start={shown.start}
          onClick={() => wordsRef.current && onOpen(shown.e, shown, wordsRef.current)}
        >
          <span className="words" ref={wordsRef}>
            <Words e={shown.e} from={shown.start} to={shown.end} marked />
            {shown.long ? "…" : null}
          </span>
          {slot.dated && <time>{longDay(shown.e)}</time>}
        </button>
      )}
    </div>
  );
}

// ---------- motion ----------
function focusIn(node: Element, delay = 0, photo = false) {
  node.animate(
    photo
      ? [{ clipPath: "inset(0 0 100% 0 round 14px)" }, { clipPath: "inset(0 0 0 0 round 14px)" }]
      : [
          { opacity: 0, transform: "translateY(18px)" },
          { opacity: 1, transform: "none" },
        ],
    { duration: photo ? 720 : 460, delay, easing: settle, fill: "backwards" },
  );
}

function sweep(node: Element | null, delay: number) {
  if (node?.querySelector(".gold,.blue,.under"))
    node.animate([{ "--sweep": "0%" }, { "--sweep": "100%" }], {
      duration: 900,
      delay,
      easing: "ease-in-out",
      fill: "backwards",
    });
}

function focusOnSight() {
  if (stillness().matches || typeof IntersectionObserver === "undefined") return;
  const browse = document.querySelector("#browse");
  if (!browse) return;
  let turn = 0;
  let last = 0;
  const seen = new IntersectionObserver((found) => {
    for (const { target, isIntersecting } of found) {
      if (!isIntersecting) continue;
      seen.unobserve(target);
      if (performance.now() - last > 200) turn = 0;
      last = performance.now();
      const wait = Math.min(turn++, 5) * 60;
      if (target.matches(".window-photo")) focusIn(target, wait, true);
      else {
        focusIn(target, wait);
        sweep(target, wait + 300);
      }
    }
  });
  for (const node of browse.querySelectorAll(".year span,.moment,.phrase,.window-photo"))
    seen.observe(node);
  return () => seen.disconnect();
}

function drift() {
  const browse = document.querySelector<HTMLElement>("#browse");
  if (!browse || !browse.classList.contains("memories") || browse.hidden || stillness().matches)
    return;
  const middle = innerHeight / 2;
  const nodes = [...browse.querySelectorAll<HTMLElement>(".window-photo")].map(
    (node) => [node, node.getBoundingClientRect()] as const,
  );
  for (const [node, r] of nodes) {
    if (r.bottom < -80 || r.top > innerHeight + 80) continue;
    node.style.setProperty(
      "--depth",
      Math.max(-1, Math.min(1, (r.top + r.height / 2 - middle) / middle)).toFixed(3),
    );
  }
}

function lift(node: HTMLElement): Lifted | null {
  const r = node.getBoundingClientRect();
  if (stillness().matches || !r.width) return null;
  const style = getComputedStyle(node);
  const copy = node.cloneNode(true) as HTMLElement;
  copy.className = "traveller " + (node.tagName === "IMG" ? "" : copy.className);
  copy.removeAttribute("id");
  copy.setAttribute("aria-hidden", "true");
  Object.assign(copy.style, {
    left: r.left + "px",
    top: r.top + "px",
    width: r.width + "px",
    height: r.height + "px",
    font: style.font,
    letterSpacing: style.letterSpacing,
    color: style.color,
    transform: "none",
  });
  return { copy, r, size: parseFloat(style.fontSize) };
}

function fly(
  from: Lifted | null,
  target: HTMLElement | null,
  size?: number,
  box = target?.getBoundingClientRect(),
) {
  if (!from || !box?.width) return;
  const paper = document.querySelector("article");
  if (!paper) return;
  const { copy, r } = from;
  paper.append(copy);
  const photo = copy.tagName === "IMG";
  const scale = photo ? 1 : (size || parseFloat(getComputedStyle(target!).fontSize)) / from.size;
  const move = `translate(${box.left - r.left}px,${box.top - r.top}px) scale(${scale})`;
  const end = photo
    ? {
        left: box.left + "px",
        top: box.top + "px",
        width: box.width + "px",
        height: box.height + "px",
      }
    : { transform: move };
  const start = photo
    ? { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" }
    : { transform: "none" };
  const flight = copy.animate(
    [
      { ...start, opacity: 1 },
      { opacity: 1, offset: 0.7 },
      { ...end, opacity: 0 },
    ],
    {
      duration: 640,
      easing: "cubic-bezier(.45,.05,.2,1)",
    },
  );
  flight.onfinish = flight.oncancel = () => copy.remove();
  setTimeout(() => copy.remove(), 1000);
}

function land(diary: Diary, from: Lifted | null, f: Sentence | null) {
  if (from) {
    document.querySelector("main")?.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 480,
      delay: 380,
      easing: "ease-out",
      fill: "backwards",
    });
    if (f) {
      const [line] = diary.surface.rects(f.start, f.end);
      const target =
        (diary.surface.rich?.view.dom as HTMLElement | undefined) ?? diary.surface.field;
      if (target) fly(from, target, parseFloat(getComputedStyle(target).fontSize), line);
    } else fly(from, document.querySelector<HTMLElement>("#entryPhoto img"));
  }
  if (f) trace(diary, f);
}

/** A passing light over the phrase, drawn beside the owner's marks and never saved. */
function trace(diary: Diary, { start, end }: Sentence) {
  document.querySelector("#trace")?.remove();
  const page = document.querySelector("#page");
  if (!page) return;
  const layer = document.createElement("div");
  layer.id = "trace";
  layer.setAttribute("aria-hidden", "true");
  page.append(layer);
  const bounds = (diary.surface.rich?.view.dom ?? diary.surface.mirror)?.getBoundingClientRect();
  if (!bounds) return;
  diary.surface.rects(start, end).forEach((line, i) => {
    if (line.width < 2) return;
    const light = document.createElement("i");
    Object.assign(light.style, {
      left: line.left - bounds.left + "px",
      top: line.top - bounds.top + "px",
      width: line.width + "px",
      height: line.height + "px",
    });
    light.style.setProperty("--turn", String(i));
    layer.append(light);
  });
  setTimeout(() => layer.remove(), 3600);
}

function recognise(e: Entry, f: Sentence | null) {
  const selector = f
    ? `#browse .phrase[data-entry="${CSS.escape(e.id)}"][data-start="${f.start}"]`
    : `#browse .window-photo[data-entry="${CSS.escape(e.id)}"]`;
  const node = document.querySelector<HTMLElement>(selector);
  node?.focus({ preventScroll: true });
  if (node && !stillness().matches)
    node.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 420, easing: settle });
}
