// The sheet: text, topics on the left, marks on the right, thoughts beyond it. The words are drawn
// by React; everything that depends on where they stand is placed after measuring them, in the same
// frame. Element names are those of the live diary, whose stylesheets this version shares.
import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { type Diary, useLit } from "~/data/diary";
import { has, type Note, norm, clean, type PhotoItem, quote } from "~/data/journal";
import { labels } from "~/lib/signs";
import { icons, longDate, photoOptions, styleOf } from "~/lib/text";
import { Sign } from "./marks";
import { Turns, Voices } from "./margin";
import { openOverflow, openPassage, openPhoto, sheetWidth } from "./panels";
import { settle, stillness, type Surface } from "./surface";
import { RichEditor } from "./tiptap-editor";
import { Tools } from "./tools";
import { Photograph } from "./words";

type Bar = { note: Note; left: number; top: number; width: number; height: number };
type QuoteBar = { top: number; height: number };
type Mark = { note: Note; kind: string };
type Line = { top: number; marks: Mark[] };
type Marks = { bars: Bar[]; quotes: QuoteBar[]; lines: Line[] };

/** Below this width (or when marginStyle is "below") later thoughts follow the text. */
export const isBeside = (diary: Diary) =>
  diary.display.marginStyle !== "below" &&
  Math.min(sheetWidth(diary.display), innerWidth * 0.9) >= 960;

export function Sheet({ diary, headline }: { diary: Diary; headline: boolean }) {
  const { surface, data, display, frosted } = diary;
  const beside = isBeside(diary);
  const [marks, setMarks] = useState<Marks>({ bars: [], quotes: [], lines: [] });
  const [topics, setTopics] = useState<{ pos: number; top: string } | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const heard = useRef<object>(null);

  const allPhotos: PhotoItem[] = data.photos.length
    ? data.photos
    : data.photo
      ? [{ id: data.photoId || "0", url: data.photo, layout: data.photoLayout }]
      : [];
  const lead = allPhotos[0];
  const abovePhotos = allPhotos.filter((p) => photoOptions(data, p.layout).placement === "above");
  const belowPhotos = allPhotos.filter((p) => photoOptions(data, p.layout).placement !== "above");
  const sources = diary.entries.flatMap((from) =>
    from.notes.filter((n) => n.links?.includes(data.id)).map((n) => ({ from, n })),
  );
  const activePractice = data.practice
    ? (diary.journal.practices.find((p) => p.id === data.practice) ?? null)
    : null;
  const placeholder = sources.length
    ? "Continue your thought here…"
    : frosted
      ? "Start writing…"
      : "";

  useLayoutEffect(() => {
    if (diary.browsing) return;
    const root = page.current!;
    placeTopics(surface, root);
    const next = readMarks(diary);
    if (!same(marks, next)) setMarks(next);
    surface.syncAway();
    const maxSigns = Math.min(3, Math.max(1, ...next.lines.map((l) => l.marks.length)));
    root.style.setProperty(
      "--rail-used",
      maxSigns === 1 ? "42px" : maxSigns === 2 ? "70px" : "98px",
    );
    if (innerWidth <= 650) return;
    const voiceGap =
      display.marginStyle === "compact" ? 10 : display.marginStyle === "cards" ? 12 : 18;
    placeVoices(surface, root, beside, voiceGap);
    // The text comes first. Later thoughts follow once, when the entry opens.
    if (heard.current !== data && !stillness().matches)
      [...root.querySelectorAll("#voices > *")].forEach((b, i) =>
        b.animate(
          [
            {
              opacity: 0,
              transform: beside
                ? b.classList.contains("left-side")
                  ? "translateX(10px)"
                  : "translateX(-10px)"
                : "translateY(8px)",
            },
            { opacity: 1, transform: "none" },
          ],
          { duration: 480, delay: 260 + Math.min(i, 6) * 90, easing: settle, fill: "backwards" },
        ),
      );
    heard.current = data;
  });

  const photoButton = (item: PhotoItem | undefined, isPrimary: boolean, isInline = false) => (
    <button
      key={item?.id ?? "empty-photo"}
      id={isPrimary ? "entryPhoto" : undefined}
      className={isPrimary ? undefined : "entryPhotoItem"}
      type="button"
      aria-label="Photo layout"
      hidden={!item}
      style={{ position: isInline ? "absolute" : "static" }}
      onClick={() => item && openPhoto(diary, item.id)}
    >
      {item && <Photograph e={data} photo={item} onLoad={() => diary.draw()} />}
    </button>
  );
  const photoGroup = (items: PhotoItem[]) => {
    if (!items.length) return null;
    if (items.length === 1) return photoButton(items[0], items[0] === lead);
    return (
      <div className="photo-strip">{items.map((item) => photoButton(item, item === lead))}</div>
    );
  };
  const toLine = (clientY: number) => surface.position(clientY - surface.top);
  const addTopic = () => {
    const { point } = surface;
    const pos = point ? data.text.lastIndexOf("\n", point - 1) + 1 : 0;
    flushSync(() => setTopics({ pos, top: surface.dot.style.top }));
    const box = page.current!.querySelector("#topicBox")!;
    box.querySelector("input")!.focus();
    box.scrollIntoView({ block: "nearest" });
  };

  return (
    <main hidden={diary.browsing} style={{ maxWidth: sheetWidth(display) }}>
      <button type="button" id="back" hidden={!diary.returnTo} onClick={() => diary.returnTo?.()}>
        ← Back
      </button>
      <h1 id="entryHeading">
        {frosted ? (
          <>
            {data.title}
            {data.time && !headline && <time>{data.time}</time>}
          </>
        ) : (
          <>
            {longDate(data.date, {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
            <span>{data.time}</span>
          </>
        )}
      </h1>
      <Tools diary={diary} />
      <div id="sources">
        {sources.map(({ from, n }) => (
          <button type="button" key={n.id} onClick={() => diary.jump(from, n)}>
            ↖ {from.date} · {quote(from, n).slice(0, 55)}
          </button>
        ))}
      </div>
      {activePractice && (
        <aside className="practice-card" aria-label={activePractice.name}>
          <div className="practice-card-head">
            <strong>{activePractice.name}</strong>
            {activePractice.prompts.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  diary.promptsHidden = !diary.promptsHidden;
                  diary.draw();
                }}
              >
                {diary.promptsHidden ? "Show prompts" : "Hide prompts"}
              </button>
            )}
          </div>
          {!diary.promptsHidden && activePractice.prompts.length > 0 && (
            <ul>
              {activePractice.prompts.map((q, i) => (
                <li key={i}>{q}</li>
              ))}
            </ul>
          )}
        </aside>
      )}
      {photoGroup(abovePhotos)}
      <div
        id="page"
        ref={(node) => {
          page.current = node;
          if (node) surface.page = node;
        }}
        onPointerMove={(e) => {
          const target = e.target as Element;
          if (target.closest("#left button:not(#dot)")) return;
          if (topics || e.pointerType === "touch" || diary.palette?.open) return;
          if (target.closest(".symbol")) surface.away(true);
          else toLine(e.clientY);
        }}
      >
        <div
          id="left"
          onClick={(e) => {
            if (e.target !== e.currentTarget) return;
            toLine(e.clientY);
            addTopic();
          }}
        >
          <button
            type="button"
            id="dot"
            title="Add topic"
            aria-label="Add topic"
            ref={(node) => {
              if (node) surface.dot = node;
            }}
            onClick={addTopic}
          >
            •
          </button>
          {[...data.tags]
            .sort((a, b) => a.pos - b.pos)
            .map((t) => (
              <button
                type="button"
                key={t.name}
                className="tag"
                data-from={t.pos}
                onClick={() => diary.topic(t.name)}
              >
                {t.name}
              </button>
            ))}
        </div>
        <div id="topicBox" hidden={!topics} style={{ top: topics?.top }}>
          {topics && <TopicForm diary={diary} pos={topics.pos} close={() => setTopics(null)} />}
        </div>
        <Bars diary={diary} bars={marks.bars} quotes={marks.quotes} />
        <RichEditor diary={diary} placeholder={placeholder} />
        <div id="rail">
          <button
            type="button"
            id="add"
            className="dot"
            title="Mark paragraph"
            aria-label="Mark paragraph"
            ref={(node) => {
              if (node) surface.add = node;
            }}
            onClick={() => {
              diary.hide();
              diary.paragraph();
            }}
          >
            •
          </button>
          {marks.lines.map(({ top, marks: all }) =>
            all.slice(0, 3).map((mark, slot) => {
              const rest = slot === 2 && all.length > 3;
              return (
                <MarkButton
                  key={`${mark.note.id}:${rest ? "…" : mark.kind}`}
                  diary={diary}
                  note={mark.note}
                  kind={rest ? "…" : mark.kind}
                  top={top}
                  slot={slot}
                  act={() =>
                    rest
                      ? openOverflow(diary, all.slice(2))
                      : openPassage(diary, data, mark.note, mark.kind)
                  }
                />
              );
            }),
          )}
        </div>
        <div id="voices">
          <Voices diary={diary} beside={beside} />
        </div>
        <div id="beyond">
          <Turns diary={diary} />
        </div>
      </div>
      {belowPhotos.length
        ? photoGroup(belowPhotos)
        : !allPhotos.length
          ? photoButton(undefined, true)
          : null}
      {data.detached && data.detached.length > 0 && (
        <details className="detached-box">
          <summary>Detached passages · {data.detached.length}</summary>
          {data.detached.map((d) => (
            <div key={d.id} className="detached-item">
              <blockquote>
                {d.sign && <Sign kind={d.sign} />}
                {d.quote || "Removed passage"}
              </blockquote>
              {d.comments.map((c, i) => (
                <p key={c.id ?? i} className="detached-comment">
                  {c.text}
                  <time>
                    {longDate(c.date, { day: "numeric", month: "short", year: "numeric" })}
                  </time>
                </p>
              ))}
              {d.links.length > 0 && (
                <div className="detached-links">
                  {d.links.map((id) => {
                    const dest = diary.entries.find((x) => x.id === id);
                    return (
                      dest && (
                        <button
                          type="button"
                          key={id}
                          className="link"
                          onClick={() => diary.jump(dest)}
                        >
                          ↗ {dest.date} · {dest.title || dest.text.slice(0, 40) || "Entry"}
                        </button>
                      )
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </details>
      )}
      <footer id="guide">
        <span id="status">Left dot · Topics　 Right dot · Marks</span>
        {!frosted && (
          <button type="button" id="focus" onClick={() => diary.focus()}>
            Focus
          </button>
        )}
      </footer>
    </main>
  );
}

// ---------- the parts ----------
function Bars({ diary, bars, quotes }: { diary: Diary; bars: Bar[]; quotes: QuoteBar[] }) {
  const lit = useLit(diary);
  return (
    <div id="paint">
      {bars.map(({ note, ...place }, i) => (
        <i key={i} className={styleOf(note) + (lit === note ? " active" : "")} style={place} />
      ))}
      {quotes.map((q, i) => (
        <b key={`q-${i}`} className="quote-bar" style={q} />
      ))}
    </div>
  );
}

function MarkButton({
  diary,
  note,
  kind,
  top,
  slot,
  act,
}: Mark & { diary: Diary; top: number; slot: number; act: () => void }) {
  // A sign that has just been set arrives once.
  const [since, setSince] = useState(() => {
    const { newSign } = diary;
    if (newSign?.note !== note || newSign.kind !== kind) return null;
    const passed = performance.now() - newSign.at;
    return passed > 900 ? null : passed;
  });
  useLayoutEffect(() => {
    if (since === null) return;
    const timer = setTimeout(() => setSince(null), 900 - since);
    return () => clearTimeout(timer);
  }, [since]);
  const light = () => diary.preview(note);
  const dim = () => diary.preview(diary.active);
  return (
    <button
      type="button"
      className={"symbol" + (since === null ? "" : " arriving")}
      aria-label={`${labels[kind] || "More"} · ${quote(diary.data, note)}`}
      style={
        {
          top,
          "--slot": slot,
          "--since": since === null ? undefined : `${-since}ms`,
        } as React.CSSProperties
      }
      onPointerEnter={light}
      onFocus={light}
      onPointerLeave={dim}
      onBlur={dim}
      onClick={act}
    >
      <Sign kind={kind} />
    </button>
  );
}

function TopicForm({ diary, pos, close }: { diary: Diary; pos: number; close: () => void }) {
  const [words, setWords] = useState("");
  const { data, journal } = diary;
  const names = journal.topics();
  const form = useRef<HTMLFormElement>(null);
  useLayoutEffect(() => {
    const stop = new AbortController();
    const outside = (e: Event) => {
      const box = form.current!.parentElement!;
      if (!box.contains(e.target as Node) && e.target !== diary.surface.dot) close();
    };
    document.addEventListener("pointerdown", outside, stop);
    document.addEventListener("keydown", (e) => e.key === "Escape" && close(), stop);
    return () => stop.abort();
  });
  const done = (change: () => void) => () => {
    change();
    close();
    diary.draw();
  };
  return (
    <form
      ref={form}
      onSubmit={(e) => {
        e.preventDefault();
        done(() => diary.addTopic(words, pos))();
      }}
    >
      <input
        required
        aria-label="Topic"
        autoComplete="off"
        placeholder="Topic…"
        value={words}
        onChange={(e) => setWords(e.target.value)}
      />
      <div id="choices">
        {names
          .filter((n) => norm(n).includes(norm(words)))
          .map((n) =>
            has(data, n) ? (
              <button type="button" key={n} onClick={done(() => diary.removeTopic(n))}>
                Remove · {n}
              </button>
            ) : (
              <button type="button" key={n} onClick={done(() => diary.addTopic(n, pos))}>
                {n}
              </button>
            ),
          )}
      </div>
      <button id="apply" hidden={!clean(words) || names.some((n) => norm(n) === norm(words))}>
        Add
      </button>{" "}
      <button type="button" id="cancel" onClick={close}>
        Cancel
      </button>
    </form>
  );
}

// ---------- placing, after the words are drawn ----------
function placeTopics(surface: Surface, root: HTMLElement) {
  let bottom = 0;
  for (const b of root.querySelectorAll<HTMLElement>("#left .tag")) {
    const from = Number(b.dataset.from);
    const [line] = surface.rects(from, from + 1);
    if (!line) continue;
    const top = Math.max(bottom, line.top - surface.top - 5);
    b.style.top = top + "px";
    bottom = top + b.offsetHeight;
  }
  root.style.minHeight = bottom + "px";
  // On a phone the topics follow the last line, see journal-devices.css.
  root.style.setProperty("--text-end", surface.contentHeight + surface.gap + "px");
  root.style.setProperty("--labels", root.querySelector<HTMLElement>("#left")!.offsetHeight + "px");
}

function readMarks({ surface, data }: Diary): Marks {
  const bounds = (surface.rich?.view.dom ?? surface.mirror)?.getBoundingClientRect();
  if (!bounds) return { bars: [], quotes: [], lines: [] };
  const { lineHeight } = surface;
  const bars: Bar[] = [];
  const quotes: QuoteBar[] = [];
  const lines = new Map<number, Line>();
  for (const note of [...data.notes].sort((a, b) => a.start - b.start)) {
    const found = surface.rects(note.start, note.end);
    if (!found[0]) continue;
    for (const r of found)
      bars.push({
        note,
        left: r.left - bounds.left,
        top: r.top - bounds.top + r.height * 0.62,
        width: r.width,
        height: r.height * 0.42,
      });
    if (note.blockquote && !surface.rich) {
      const first = found[0];
      const last = found.at(-1)!;
      const top = first.top - bounds.top;
      const bottom = last.bottom - bounds.top;
      quotes.push({ top: top + 3, height: Math.max(14, bottom - top - 6) });
    }
    const center = found[0].top - bounds.top + found[0].height / 2;
    const number = Math.floor(center / lineHeight);
    const line = lines.get(number) ?? { top: center - 15, marks: [] };
    lines.set(number, line);
    for (const kind of icons(note)) line.marks.push({ note, kind });
  }
  return { bars, quotes, lines: [...lines.values()] };
}
const same = (a: Marks, b: Marks) =>
  a.bars.length === b.bars.length &&
  a.quotes.length === b.quotes.length &&
  a.lines.length === b.lines.length &&
  a.bars.every((x, i) => (Object.keys(x) as (keyof Bar)[]).every((k) => x[k] === b.bars[i]![k])) &&
  a.quotes.every((x, i) => x.top === b.quotes[i]!.top && x.height === b.quotes[i]!.height) &&
  a.lines.every((x, i) => {
    const y = b.lines[i]!;
    return (
      x.top === y.top &&
      x.marks.length === y.marks.length &&
      x.marks.every((m, j) => m.note === y.marks[j]!.note && m.kind === y.marks[j]!.kind)
    );
  });

function placeVoices(surface: Surface, root: HTMLElement, beside: boolean, gap = 18) {
  let rightBottom = 0;
  let leftBottom = 0;
  const leftEl = root.querySelector<HTMLElement>("#left");
  const voicesEl = root.querySelector<HTMLElement>("#voices");
  // Leave room for any topics already placed in the left margin.
  if (beside && leftEl) {
    for (const tag of leftEl.querySelectorAll<HTMLElement>(".tag")) {
      const tagEnd = (parseFloat(tag.style.top) || 0) + tag.offsetHeight + 24;
      if (tagEnd > leftBottom) leftBottom = tagEnd;
    }
  }
  const canUseLeft = beside && !!leftEl && !!voicesEl && leftEl.offsetWidth >= 140;
  const leftColWidth = canUseLeft ? Math.max(100, leftEl!.offsetWidth - 36) : 0;
  const leftOffset =
    canUseLeft && voicesEl
      ? leftEl!.getBoundingClientRect().left - voicesEl.getBoundingClientRect().left + 8
      : 0;

  for (const b of root.querySelectorAll<HTMLElement>(".voice")) {
    if (!beside) {
      b.classList.remove("left-side");
      b.style.top = "";
      b.style.left = "";
      b.style.width = "";
      continue;
    }
    const [line] = surface.rects(Number(b.dataset.from), Number(b.dataset.to));
    const ideal = (line?.top ?? surface.top) - surface.top;
    const rightY = Math.max(rightBottom, ideal);
    const leftY = Math.max(leftBottom, ideal);
    // Use the left margin when the right side would push this note noticeably below its line.
    if (canUseLeft && rightBottom > ideal + 20 && leftY < rightY - 12) {
      b.classList.add("left-side");
      b.style.left = leftOffset + "px";
      b.style.width = leftColWidth + "px";
      b.style.top = leftY + "px";
      leftBottom = leftY + b.offsetHeight + gap;
    } else {
      b.classList.remove("left-side");
      b.style.left = "";
      b.style.width = "";
      b.style.top = rightY + "px";
      rightBottom = rightY + b.offsetHeight + gap;
    }
  }
  const height = (id: string) => root.querySelector<HTMLElement>(id)!.offsetHeight + "px";
  root.style.setProperty(
    "--margin-end",
    Math.max(parseFloat(root.style.minHeight) || 0, rightBottom, leftBottom) + "px",
  );
  root.style.setProperty("--voices", beside ? "0px" : height("#voices"));
  root.style.setProperty("--beyond", height("#beyond"));
}
