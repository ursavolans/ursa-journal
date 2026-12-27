// The reading views: Journal (Feed & Overview), Topics, Marginalia, Collections, Connections.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Diary } from "~/data/diary";
import { clean, type Entry, has, norm, quote } from "~/data/journal";
import { BELOW, constellation, words } from "~/lib/constellation";
import { labels } from "~/lib/signs";
import { longDate, shortDated, styleOf } from "~/lib/text";
import { Feed } from "./feed";
import { Sign } from "./marks";
import { openPassage, openPassageActions, openPracticeEditor, openPrompt } from "./panels";
import { Reading } from "./words";

export function Browse({ diary }: { diary: Diary }) {
  const { browsing, view, period, overview } = diary;
  return (
    <section
      id="browse"
      hidden={!browsing}
      className={browsing && view === "Journal" && overview ? "memories" : undefined}
      data-view={browsing ? view : "Journal"}
      data-day={
        browsing && view === "Journal" && /^\d{4}-\d{2}-\d{2}$/.test(period) ? "" : undefined
      }
    >
      {browsing &&
        (view === "Journal" ? (
          <Feed diary={diary} />
        ) : view === "Topics" ? (
          <Topics diary={diary} />
        ) : view === "Marginalia" ? (
          <Marginalia diary={diary} />
        ) : view === "Collections" ? (
          <Collections diary={diary} />
        ) : view === "Practices" ? (
          <Practices diary={diary} />
        ) : (
          <Connections diary={diary} />
        ))}
    </section>
  );
}

export function Library({ diary }: { diary: Diary }) {
  const { view, selection, period, query, excluded, dreamOnly, signFilter } = diary;
  const sections: [string, () => void][] = [
    ["Journal", () => diary.feed()],
    ["Topics", () => diary.openTopics()],
    ["Marginalia", () => diary.openMarginalia()],
    ["Collections", () => diary.openCollections()],
    ["Practices", () => diary.openPractices()],
  ];
  const active = selection.length || period || query || excluded.length || dreamOnly || signFilter;
  const summary = [period, excluded.length ? `Excluding ${excluded.length}` : ""]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="library">
      {sections.map(([name, open]) => (
        <button
          type="button"
          key={name}
          aria-current={name === view ? "page" : undefined}
          onClick={open}
        >
          {name}
        </button>
      ))}
      {active ? (
        <>
          <button type="button" className="reset" onClick={() => diary.clearFilters()}>
            Clear filters ×
          </button>
          {summary && <span>{summary}</span>}
        </>
      ) : null}
    </div>
  );
}

function Topics({ diary }: { diary: Diary }) {
  const [q, setQ] = useState(diary.topicQuery);
  const names = diary.journal.topics();
  const visible = names.filter((n) => norm(n).includes(norm(q)));
  return (
    <>
      <Library diary={diary} />
      <h1 className="section">Topics</h1>
      <input
        placeholder="Search topics"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          diary.topicQuery = e.target.value;
        }}
      />
      <div>
        {visible.map((n) => (
          <div key={n} className="item">
            <button
              type="button"
              onClick={() => {
                const y = scrollY;
                const search = q;
                diary.origin = () => diary.openTopics(search, y);
                diary.topic(n, false);
              }}
            >
              {n}
              {"   ·   "}
              {diary.entries.filter((e) => has(e, n)).length}
            </button>
            <button
              type="button"
              onClick={() => {
                openPrompt(diary, {
                  title: "Rename or merge topic",
                  placeholder: "New name or existing topic…",
                  initial: n,
                  submitLabel: "Save",
                  onSubmit: (raw) => {
                    const value = clean(raw);
                    if (!value || value === n) return;
                    const other = names.find((a) => a !== n && norm(a) === norm(value));
                    if (other && !confirm(`Merge “${n}” into “${other}” in all entries?`)) return;
                    diary.renameTopic(n, value, other);
                  },
                });
              }}
            >
              Rename / Merge
            </button>
          </div>
        ))}
      </div>
    </>
  );
}

const marginaliaLabels = Object.fromEntries(
  Object.entries(labels).filter(([k]) => k !== "under" && k !== "gold" && k !== "blue"),
);

function Marginalia({ diary }: { diary: Diary }) {
  const { marginFilter: filter, marginYear: year, entries } = diary;
  const years = [...new Set(entries.map((e) => e.date.slice(0, 4)))];
  const baseFragments = entries
    .filter((e) => e.date.startsWith(year) && diary.matches(e))
    .sort((a, b) => (b.date + (b.time || "")).localeCompare(a.date + (a.time || "")))
    .flatMap((e) =>
      [...e.notes]
        .sort((a, b) => a.start - b.start)
        .map((n) => {
          const icons = [
            n.sign,
            n.comments?.length ? "comment" : null,
            n.links?.length ? "link" : null,
          ].filter((k): k is string => !!k);
          return { e, n, icons };
        })
        .filter(({ icons }) => icons.length > 0),
    );

  const detachedRows = entries
    .filter((e) => e.date.startsWith(year) && diary.matches(e) && e.detached?.length)
    .sort((a, b) => (b.date + (b.time || "")).localeCompare(a.date + (a.time || "")))
    .flatMap((e) => (e.detached ?? []).map((d) => ({ e, d })));

  const counts = new Map<string, number>();
  for (const { icons } of baseFragments)
    for (const k of icons) counts.set(k, (counts.get(k) ?? 0) + 1);

  const showingDetached = filter === "detached";
  const fragments =
    filter && !showingDetached
      ? baseFragments.filter(({ icons }) => icons.includes(filter))
      : baseFragments;

  let lastMonth = "";
  return (
    <>
      <Library diary={diary} />
      <div className="view-head">
        <h1 className="section">Marginalia</h1>
        {years.length > 0 && (
          <select
            className="year-pill"
            aria-label="All years"
            value={year}
            onChange={(ev) => diary.openMarginalia(filter, ev.target.value)}
          >
            <option value="">All years</option>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="sign-bar" role="group" aria-label="Filter by mark">
        <button
          type="button"
          className="sign-chip"
          aria-pressed={!filter}
          onClick={() => diary.openMarginalia("", year)}
        >
          All <span className="cnt">{baseFragments.length}</span>
        </button>
        {Object.entries(marginaliaLabels).map(([key, name]) => {
          const cnt = counts.get(key) ?? 0;
          if (!cnt && filter !== key) return null;
          return (
            <button
              type="button"
              key={key}
              className="sign-chip"
              aria-pressed={filter === key}
              onClick={() => diary.openMarginalia(filter === key ? "" : key, year)}
            >
              <Sign kind={key} />
              {name}
              <span className="cnt">{cnt}</span>
            </button>
          );
        })}
        {(detachedRows.length > 0 || showingDetached) && (
          <button
            type="button"
            className="sign-chip"
            aria-pressed={showingDetached}
            onClick={() => diary.openMarginalia(showingDetached ? "" : "detached", year)}
          >
            Detached <span className="cnt">{detachedRows.length}</span>
          </button>
        )}
      </div>
      {showingDetached ? (
        <>
          {!detachedRows.length && <p>No detached passages</p>}
          {detachedRows.map(({ e, d }) => {
            const monthKey = e.date.slice(0, 7);
            const showMonth = monthKey !== lastMonth;
            if (showMonth) lastMonth = monthKey;
            const monthTitle = longDate((monthKey + "-01").slice(0, 10), {
              month: "long",
              year: "numeric",
            });
            const hasComments = d.comments.length > 0;
            return (
              <div key={`${e.id}:det:${d.id}`} style={{ display: "contents" }}>
                {showMonth && <div className="month-label">{monthTitle}</div>}
                <div className={"fragment marg-card" + (hasComments ? "" : " solo")}>
                  <div className="marg-quote-wrap">
                    <div className="marg-meta">
                      {d.sign && <Sign kind={d.sign} />}
                      <time>{shortDated(e.date)}</time>
                      <span className="detached-badge">Detached</span>
                    </div>
                    <button type="button" className="entry" onClick={() => diary.jump(e)}>
                      <span>{d.quote || "Removed passage"}</span>
                    </button>
                  </div>
                  {hasComments && (
                    <div className="marg-pen">
                      {d.comments.map((c, i) => (
                        <span key={c.id ?? i} className="pen-note">
                          {c.text}
                          <time className="pen-date">{shortDated(c.date)}</time>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </>
      ) : (
        <>
          {!fragments.length && <p className="empty-state">No matching passages</p>}
          {fragments.map(({ e, n }) => {
            const monthKey = e.date.slice(0, 7);
            const showMonth = monthKey !== lastMonth;
            if (showMonth) lastMonth = monthKey;
            const monthTitle = longDate((monthKey + "-01").slice(0, 10), {
              month: "long",
              year: "numeric",
            });
            const topics = diary.journal.topics([e]);
            const hasComments = !!(n.comments && n.comments.length > 0);
            return (
              <div key={`${e.id}:${n.id ?? n.start}`} style={{ display: "contents" }}>
                {showMonth && <div className="month-label">{monthTitle}</div>}
                <div className={"fragment marg-card" + (hasComments ? "" : " solo")}>
                  <div className="marg-quote-wrap">
                    <div className="marg-meta">
                      {n.sign && <Sign kind={n.sign} />}
                      <time>{shortDated(e.date)}</time>
                      {topics.length > 0 && <span>· {topics.join(" · ")}</span>}
                      <button
                        type="button"
                        className="more-btn"
                        aria-label="Passage actions"
                        onClick={() => openPassageActions(diary, e, n)}
                      >
                        ···
                      </button>
                    </div>
                    <button type="button" className="entry" onClick={() => diary.jump(e, n)}>
                      <span className={styleOf(n) || undefined}>{quote(e, n)}</span>
                    </button>
                    {n.links && n.links.length > 0 && (
                      <button
                        type="button"
                        className="link-pill"
                        onClick={() => openPassage(diary, e, n, "link")}
                      >
                        <Sign kind="link" />
                        Links · {n.links.length}
                      </button>
                    )}
                  </div>
                  {hasComments && (
                    <button
                      type="button"
                      className="marg-pen"
                      aria-label="Comment"
                      onClick={() => openPassage(diary, e, n, "comment")}
                    >
                      {n.comments!.map((c, i) => (
                        <span key={c.id ?? i} className="pen-note">
                          {c.text}
                          <time className="pen-date">{shortDated(c.date)}</time>
                        </span>
                      ))}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </>
      )}
    </>
  );
}

function Collections({ diary }: { diary: Diary }) {
  const c = diary.collection;
  const { entries } = diary;
  const [board, setBoard] = useState(false);
  return (
    <>
      <Library diary={diary} />
      <div className="view-head">
        <h1 className={c ? undefined : "section"}>{c?.name || "Collections"}</h1>
        {c && c.items.length > 0 && (
          <div className="collection-modes" role="group" aria-label="Collection view">
            <button
              type="button"
              className="sign-chip"
              aria-pressed={!board}
              onClick={() => setBoard(false)}
            >
              List
            </button>
            <button
              type="button"
              className="sign-chip"
              aria-pressed={board}
              onClick={() => setBoard(true)}
            >
              Board
            </button>
          </div>
        )}
      </div>
      {!c ? (
        <>
          {!diary.journal.collections.length ? (
            <p className="empty-state">Choose Collect on a sheet or in Marginalia.</p>
          ) : (
            <div className="catalogue">
              {diary.journal.collections.map((item) => (
                <div key={item.id ?? item.name} className="item">
                  <button type="button" onClick={() => diary.openCollections(item)}>
                    {item.name} · {item.items.length}
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      ) : board ? (
        <div className="board-grid">
          {c.items.map((item, i) => {
            const e = entries.find((x) => x.id === item.entry);
            const n = item.note ? e?.notes.find((x) => x.id === item.note) : undefined;
            if (!e || (item.note && !n)) return null;
            return (
              <article key={`${item.entry}:${item.note ?? ""}:${i}`} className="board-card">
                <div className="board-card-head">
                  <time>{shortDated(e.date)}</time>
                  {e.title && !n && <strong>{e.title}</strong>}
                </div>
                <button type="button" className="board-card-body" onClick={() => diary.jump(e, n)}>
                  {n ? quote(e, n) : e.text.slice(0, 260) || "Blank sheet"}
                </button>
                {n?.comments && n.comments.length > 0 && (
                  <button
                    type="button"
                    className="board-card-pen"
                    onClick={() => openPassage(diary, e, n, "comment")}
                  >
                    {n.comments.at(-1)!.text}
                  </button>
                )}
                <div className="board-card-foot">
                  {i > 0 && (
                    <button
                      type="button"
                      aria-label="Move earlier"
                      onClick={() => diary.moveCollectionItem(c, i, i - 1)}
                    >
                      ←
                    </button>
                  )}
                  {i < c.items.length - 1 && (
                    <button
                      type="button"
                      aria-label="Move later"
                      onClick={() => diary.moveCollectionItem(c, i, i + 1)}
                    >
                      →
                    </button>
                  )}
                  <button
                    type="button"
                    className="board-remove"
                    onClick={() => diary.moveCollectionItem(c, i)}
                  >
                    Remove
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        c.items.map((item, i) => {
          const e = entries.find((x) => x.id === item.entry);
          const n = item.note ? e?.notes.find((x) => x.id === item.note) : undefined;
          if (!e || (item.note && !n)) return null;
          return (
            <div key={`${item.entry}:${item.note ?? ""}:${i}`} style={{ display: "contents" }}>
              <time>{e.date}</time>
              <button type="button" className="entry" onClick={() => diary.jump(e, n)}>
                {n ? (
                  quote(e, n)
                ) : (
                  <>
                    {e.title || ""}
                    <Reading e={e} />
                  </>
                )}
              </button>
              {n && (
                <button type="button" onClick={() => openPassage(diary, e, n, "comment")}>
                  Comments · {n.comments?.length || 0}
                </button>
              )}
              {i > 0 && (
                <button type="button" onClick={() => diary.moveCollectionItem(c, i, i - 1)}>
                  ↑
                </button>
              )}
              {i < c.items.length - 1 && (
                <button type="button" onClick={() => diary.moveCollectionItem(c, i, i + 1)}>
                  ↓
                </button>
              )}
              <button type="button" onClick={() => diary.moveCollectionItem(c, i)}>
                Remove
              </button>
            </div>
          );
        })
      )}
    </>
  );
}

const starterPractices: { name: string; prompts: string[] }[] = [
  {
    name: "Morning pages",
    prompts: ["What is on my mind right now?", "What deserves gentle attention today?"],
  },
  {
    name: "Evening review",
    prompts: [
      "What moment stayed with me today?",
      "What gave energy, and what drained it?",
      "One small thing I am grateful for.",
    ],
  },
  {
    name: "Dream work",
    prompts: ["Images, places and people from the dream", "What feeling lingered on waking?"],
  },
];

function Practices({ diary }: { diary: Diary }) {
  const { practiceView: current, entries } = diary;
  const { practices } = diary.journal;

  if (current) {
    const linked = entries
      .filter((e) => e.practice === current.id)
      .sort((a, b) => (b.date + (b.time || "")).localeCompare(a.date + (a.time || "")));
    return (
      <>
        <button type="button" onClick={() => diary.openPractices(null)}>
          ← Practices
        </button>
        <div className="view-head">
          <h1>{current.name}</h1>
          <div className="practice-head-actions">
            <button type="button" onClick={() => openPracticeEditor(diary, current)}>
              Edit
            </button>
            <button type="button" className="post-btn" onClick={() => diary.startPractice(current)}>
              ＋ Write
            </button>
          </div>
        </div>
        {current.prompts.length > 0 && (
          <ul className="practice-prompts-preview">
            {current.prompts.map((q, i) => (
              <li key={i}>{q}</li>
            ))}
          </ul>
        )}
        {!linked.length ? (
          <p>No entries with this practice yet.</p>
        ) : (
          linked.map((e) => (
            <div key={e.id} className="fragment">
              <button type="button" className="entry" onClick={() => diary.jump(e)}>
                <time>{longDate(e.date, { day: "numeric", month: "long", year: "numeric" })}</time>
                {e.title && <strong>{e.title}</strong>}
                <p>{e.text.slice(0, 260) || "Blank sheet"}</p>
              </button>
            </div>
          ))
        )}
      </>
    );
  }

  return (
    <>
      <Library diary={diary} />
      <div className="view-head">
        <h1 className="section">Practices</h1>
        <button type="button" className="year-pill" onClick={() => openPracticeEditor(diary)}>
          ＋ New practice
        </button>
      </div>
      {!practices.length ? (
        <div className="practice-empty">
          <p>Create named practices with optional prompts and a history of entries for each.</p>
          <div className="practice-starters">
            {starterPractices.map((s) => (
              <button
                type="button"
                key={s.name}
                className="sign-chip"
                onClick={() => {
                  const created = diary.savePractice(s);
                  if (created) diary.openPractices(created);
                }}
              >
                ＋ {s.name}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="catalogue">
          {practices.map((p) => {
            const cnt = entries.filter((e) => e.practice === p.id).length;
            return (
              <div key={p.id} className="item">
                <button type="button" onClick={() => diary.openPractices(p)}>
                  {p.name} · {cnt}
                </button>
                <button type="button" onClick={() => diary.startPractice(p)}>
                  ＋ Write
                </button>
                <button type="button" onClick={() => openPracticeEditor(diary, p)}>
                  Edit
                </button>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

function Connections({ diary }: { diary: Diary }) {
  const { skyRows, skyBack: back, skyFrom: from } = diary;
  const rows = skyRows.filter((e) => diary.journal.neighbors(e).length > 0);
  const isPhone = innerWidth <= 650;
  const hidden = (e: Entry) => diary.journal.neighbors(e).filter((x) => !rows.includes(x));
  const reveal = (more: Entry[]) => diary.openConnections([...rows, ...more], back, from, scrollY);

  return (
    <>
      <button type="button" onClick={back ?? undefined}>
        ← Back
      </button>
      <h1>Connections</h1>
      {!rows.length ? (
        <p className="empty-state">No linked entries in this period</p>
      ) : isPhone ? (
        <div className="chains">
          {diary.journal.chains(rows).map((chain, ci) => (
            <div key={chain[0]!.id} className="chain-card">
              <div className="chain-head">
                Chain {ci + 1} · {chain.length} entries
              </div>
              {chain.map((e) => {
                const more = hidden(e);
                return (
                  <div key={e.id} className="chain-row">
                    <button type="button" className="entry" onClick={() => diary.jump(e)}>
                      <time>{shortDated(e.date)}</time>{" "}
                      {(e.title || e.text || "Blank sheet").slice(0, 60)}
                    </button>
                    {more.length > 0 && (
                      <button type="button" className="chain-more" onClick={() => reveal(more)}>
                        ＋ {more.length}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      ) : (
        <Stars diary={diary} rows={rows} from={from} hidden={hidden} reveal={reveal} />
      )}
    </>
  );
}

/** Stars and the links between them, drawn straight on the page. */
function Stars({
  diary,
  rows,
  from,
  hidden,
  reveal,
}: {
  diary: Diary;
  rows: Entry[];
  from: Entry | null;
  hidden: (e: Entry) => Entry[];
  reveal: (more: Entry[]) => void;
}) {
  const sky = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(0);
  const [lit, setLit] = useState<Entry | null>(null);
  // The page is drawn again when the window changes, so the width is read after every drawing.
  useLayoutEffect(() => setWidth(sky.current!.clientWidth));

  const links = rows.flatMap((e, i) =>
    diary.journal
      .neighbors(e)
      .map((x) => rows.indexOf(x))
      .filter((j) => j > i)
      .map((j): [number, number] => [i, j]),
  );
  const middle = Math.min(230, innerHeight * 0.24);
  const key = JSON.stringify([rows.map((e) => e.id), links, width, middle]);
  const points = useMemo(
    () =>
      width
        ? constellation(
            rows.map((e) => e.id),
            links,
            width,
            middle,
          )
        : [],
    [key],
  );
  const height = Math.max(middle * 2, ...points.map((p) => p.y + BELOW));

  return (
    <section className="stars" ref={sky} style={{ height }}>
      {width > 0 && (
        <>
          <svg className="links" width={width} height={height} aria-hidden="true">
            <mask
              id="behind-words"
              maskUnits="userSpaceOnUse"
              x={0}
              y={0}
              width={width}
              height={height}
            >
              <rect width={width} height={height} fill="#fff" stroke="none" />
              {points.map((p, i) => {
                const box = words(p);
                return (
                  <rect
                    key={rows[i]!.id}
                    x={box.left}
                    y={box.top}
                    width={box.right - box.left}
                    height={box.bottom - box.top}
                    rx={10}
                    fill="#000"
                    opacity={0.8}
                    stroke="none"
                  />
                );
              })}
            </mask>
            <g mask="url(#behind-words)">
              {links.map(([i, j]) => {
                const [a, b] = [points[i]!, points[j]!];
                // A link stops short of the star, so its rays stay clear.
                const gap = 20 / Math.hypot(b.x - a.x, b.y - a.y);
                const [dx, dy] = [(b.x - a.x) * gap, (b.y - a.y) * gap];
                return (
                  <line
                    key={rows[i]!.id + rows[j]!.id}
                    className={lit === rows[i] || lit === rows[j] ? "lit" : undefined}
                    x1={a.x + dx}
                    y1={a.y + dy}
                    x2={b.x - dx}
                    y2={b.y - dy}
                  />
                );
              })}
            </g>
          </svg>
          {rows.map((e, i) => {
            const more = hidden(e);
            return (
              <div
                key={e.id}
                className={e === from ? "star from" : "star"}
                style={{ left: points[i]!.x, top: points[i]!.y }}
              >
                <button
                  type="button"
                  onClick={() => diary.jump(e)}
                  onPointerEnter={() => setLit(e)}
                  onPointerLeave={() => setLit(null)}
                  onFocus={() => setLit(e)}
                  onBlur={() => setLit(null)}
                >
                  <svg viewBox="-22 -22 44 44" aria-hidden="true">
                    <circle r={15} />
                    <path d="M0-14Q1.4-1.4 14 0Q1.4 1.4 0 14Q-1.4 1.4-14 0Q-1.4-1.4 0-14Z" />
                  </svg>
                  <span>{e.title || e.text.trim().slice(0, 90) || "Blank sheet"}</span>
                  <time>{shortDated(e.date)}</time>
                </button>
                {more.length > 0 && (
                  <button
                    type="button"
                    className="more"
                    title="Show linked entries"
                    onClick={() => reveal(more)}
                  >
                    ＋ {more.length}
                  </button>
                )}
              </div>
            );
          })}
        </>
      )}
    </section>
  );
}
