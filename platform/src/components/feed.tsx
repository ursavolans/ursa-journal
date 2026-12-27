// Entries in a row, newest first, with search, filters and Overview.
import { useRef, useState } from "react";
import { type Diary, isEmptyEntry } from "~/data/diary";
import { skyFor } from "~/data/display";
import { has, today } from "~/data/journal";
import { labels } from "~/lib/signs";
import { icons, longDate } from "~/lib/text";
import { Glyph, Sign } from "./marks";
import { Overview, type OverviewHandle } from "./memories";
import { openCalendar, openExclusions, openRhythm } from "./panels";
import { Library } from "./reading";
import { Reading } from "./words";

export function Feed({ diary }: { diary: Diary }) {
  const { selection, period, origin, excluded, overview, frosted, dreamOnly, signFilter } = diary;
  const signOptions = Object.entries(labels).filter(
    ([k]) => k !== "under" && k !== "gold" && k !== "blue",
  );
  const [search, setSearch] = useState(diary.query);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const lastFeedKey = useRef(diary.feedKey);
  if (lastFeedKey.current !== diary.feedKey) {
    lastFeedKey.current = diary.feedKey;
    setSearch(diary.query);
    setFiltersOpen(false);
  }
  const overviewRef = useRef<OverviewHandle | null>(null);

  const rows = diary.entries.filter(diary.matches);
  const related = diary.journal.topics(rows).filter((n) => !selection.includes(n));
  const periods = [
    ...new Set([period, ...diary.entries.flatMap((e) => [e.date.slice(0, 4), e.date.slice(0, 7)])]),
  ].filter(Boolean);

  const heading = (
    <h1 className={selection.length ? undefined : "section"}>
      {selection.join(" + ") || "Journal"}
    </h1>
  );

  return (
    <>
      {origin && (
        <button type="button" onClick={origin}>
          ← Back
        </button>
      )}
      {frosted ? (
        <>
          {heading}
          <Library diary={diary} />
        </>
      ) : (
        <>
          <Library diary={diary} />
          {heading}
        </>
      )}
      <form
        onSubmit={(ev) => {
          ev.preventDefault();
          diary.query = search;
          diary.feed();
        }}
      >
        <div className="search">
          <input
            type="search"
            aria-label="Search entries, topics and comments"
            placeholder="Search journal"
            value={search}
            onChange={(ev) => setSearch(ev.target.value)}
          />
          <button type="submit" aria-label="Search">
            <Glyph shape="search" />
            <span>Search</span>
          </button>
        </div>
        <button
          type="button"
          aria-expanded={filtersOpen}
          aria-controls="filters"
          onClick={() => setFiltersOpen((v) => !v)}
        >
          <Glyph shape="filters" />
          Filters
        </button>
        <div id="filters">
          <select
            aria-label="Period"
            value={period}
            onChange={(ev) => {
              diary.period = ev.target.value;
              diary.feed();
            }}
          >
            <option value="">All</option>
            {periods.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-pressed={dreamOnly}
            onClick={() => {
              diary.dreamOnly = !dreamOnly;
              diary.feed();
            }}
          >
            ☾ Dreams
          </button>
          <select
            aria-label="Filter by sign"
            value={signFilter}
            onChange={(ev) => {
              diary.signFilter = ev.target.value;
              diary.feed();
            }}
          >
            <option value="">All signs</option>
            {signOptions.map(([k, name]) => (
              <option key={k} value={k}>
                {name}
              </option>
            ))}
          </select>
          <button type="button" onClick={() => openCalendar(diary, today())}>
            Calendar
          </button>
          <button type="button" onClick={() => openExclusions(diary)}>
            All except{excluded.length ? " · " + excluded.length : ""}
          </button>
          <button
            type="button"
            className="connections"
            onClick={() => diary.openAllConnections(rows, diary.here())}
          >
            ✧ Connections
          </button>
          {related.length > 0 && (
            <details className="topics">
              <summary>{selection.length ? "Related topics" : "Filter by topic"}</summary>
              {related.map((n) => (
                <button
                  type="button"
                  key={n}
                  onClick={() => {
                    diary.selection = [...selection, n];
                    diary.feed();
                  }}
                >
                  {n} · {rows.filter((e) => has(e, n)).length}
                </button>
              ))}
            </details>
          )}
        </div>
      </form>
      <div className="modes">
        {(["Feed", "Overview"] as const).map((label, i) => (
          <button
            type="button"
            key={label}
            aria-pressed={overview === !!i}
            onClick={() => {
              diary.arriving = !!i && !diary.overview;
              diary.overview = !!i;
              diary.feed();
            }}
          >
            {label}
          </button>
        ))}
        {overview && (
          <button type="button" className="shuffle" onClick={() => overviewRef.current?.shuffle()}>
            <Glyph shape="shuffle" />
            Shuffle
          </button>
        )}
        <button type="button" onClick={() => openRhythm(diary)}>
          Rhythm
        </button>
        <small>
          {"  "}
          {rows.length}
          {rows.length === 1 ? " entry" : " entries"}
        </small>
      </div>
      {selection.length > 1 && (
        <button
          type="button"
          onClick={() => {
            diary.selection = selection.slice(0, 1);
            diary.feed();
          }}
        >
          Clear intersection
        </button>
      )}
      {!rows.length && <p>{period ? "No entries for this period." : "No entries to show."}</p>}
      {overview ? (
        <Overview diary={diary} rows={rows} handleRef={overviewRef} />
      ) : (
        <Chronicle diary={diary} rows={rows} />
      )}
    </>
  );
}

function Chronicle({ diary, rows }: { diary: Diary; rows: Diary["entries"] }) {
  const { display: d } = diary;
  // Group consecutive entries by day (and show a month header whenever the month changes).
  const days: { month: string; date: string; items: Diary["entries"] }[] = [];
  for (const e of rows) {
    const last = days.at(-1);
    if (last && last.date === e.date) last.items.push(e);
    else days.push({ month: e.date.slice(0, 7), date: e.date, items: [e] });
  }
  let lastMonth = "";
  return (
    <>
      {days.map(({ month, date, items }) => {
        const showMonth = month !== lastMonth;
        if (showMonth) lastMonth = month;
        const monthTitle = longDate((month + "-01").slice(0, 10), {
          month: "long",
          year: "numeric",
        });
        const dayNum = longDate(date, { day: "numeric" });
        const dayWk = longDate(date, { weekday: "short" });
        return (
          <div key={date} style={{ display: "contents" }}>
            {showMonth && <div className="month-label">{monthTitle}</div>}
            <div className="day-group">
              <div className="day-col" aria-label={longDate(date, { dateStyle: "full" })}>
                <span className="day-num">{dayNum}</span>
                <span className="day-wk">{dayWk}</span>
              </div>
              <div className="day-entries">
                {items.map((e) => {
                  const topics = diary.journal.topics([e]);
                  const markKinds = [...new Set(e.notes.flatMap(icons))];
                  const commentTotal = e.notes.reduce(
                    (sum, n) => sum + (n.comments?.length || 0),
                    0,
                  );
                  const isLong = e.text.length > 340 || e.text.split("\n").length > 6;
                  const empty = isEmptyEntry(e);
                  return (
                    <div key={e.id} className="feed-card-row">
                      <button
                        type="button"
                        className="entry feed-card"
                        data-sky={d.cloud && d.skyMemory ? skyFor(d, e.id) : undefined}
                        onClick={() => diary.open(e, diary.feedHere())}
                      >
                        <span className="entry-top">
                          <time className="clock">
                            {[e.time, e.dream ? "Dream" : ""].filter(Boolean).join(" · ")}
                          </time>
                          {(markKinds.length > 0 || e.photos.length > 1) && (
                            <span className="entry-signs">
                              {markKinds.map((kind) => (
                                <Sign key={kind} kind={kind} label={labels[kind]} />
                              ))}
                              {commentTotal > 0 && <span className="cnt">{commentTotal}</span>}
                              {e.photos.length > 1 && (
                                <span className="cnt">{e.photos.length} photos</span>
                              )}
                            </span>
                          )}
                        </span>
                        {e.title && <strong className="entry-title">{e.title + "\n"}</strong>}
                        <span className={"entry-body" + (isLong ? " clamped" : "")}>
                          <Reading e={e} />
                        </span>
                        {(topics.length > 0 || isLong) && (
                          <span className="entry-foot">
                            {topics.map((t) => (
                              <span key={t} className="topic-tag">
                                {t}
                              </span>
                            ))}
                            {isLong && <span className="read-more">Read more</span>}
                          </span>
                        )}
                      </button>
                      {empty && (
                        <button
                          type="button"
                          className="empty-del"
                          aria-label="Delete empty entry"
                          title="Delete empty entry"
                          onClick={() => diary.removeEntry(e)}
                        >
                          ×
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })}
    </>
  );
}
