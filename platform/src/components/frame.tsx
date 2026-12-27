// What surrounds the sheet: the header with the date and the week, the dock, and the state of saving.
import { useLayoutEffect, useRef } from "react";
import { type Diary, useNotice } from "~/data/diary";
import { today } from "~/data/journal";
import type { Shape } from "~/lib/glyphs";
import { longDate } from "~/lib/text";
import { Glyph } from "./marks";
import {
  openAppearance,
  openCalendar,
  openConflict,
  openMenu,
  openSound,
  openUnsaved,
  roomy,
  useSound,
} from "./panels";
import { settle, stillness } from "./surface";

const isDay = (period: string) => /^\d{4}-\d{2}-\d{2}$/.test(period);

export function Header({ diary }: { diary: Diary }) {
  const { frosted, store } = diary;
  // A diary served over HTTPS may keep "demo" as the name of its browser storage, though its entries are personal.
  const examples = store.space === "demo" && location.protocol !== "https:";
  const buttons = (
    <>
      <SoundButton diary={diary} />
      <NightButton diary={diary} />
      <button
        type="button"
        id="settings"
        aria-label="Appearance"
        onClick={() => openAppearance(diary)}
      >
        Aa
      </button>
    </>
  );
  return (
    <>
      <header id="basic">
        <div className="brand">
          ✧ Ursa <small>{examples ? "Examples" : "Journal"}</small>
          {!frosted && <Sync diary={diary} />}
        </div>
        <div className="buttons">
          {!frosted && (
            <>
              <Places diary={diary} />
              <WriteButton diary={diary} />
              {buttons}
            </>
          )}
        </div>
      </header>
      <div className="landscape" aria-hidden="true">
        <canvas id="lake" />
      </div>
      <header className="mast">
        <div className="brand">{examples ? "Examples" : "Ursa Journal"}</div>
        <div className="utilities">
          {frosted && (
            <>
              <Sync diary={diary} />
              {buttons}
            </>
          )}
        </div>
        {frosted && <DateAndWeek diary={diary} />}
      </header>
      <footer className="dock" aria-label="Journal navigation">
        <div>
          {frosted && (
            <>
              <Places diary={diary} />
              <button
                type="button"
                id="focus"
                hidden={diary.browsing}
                onClick={() => diary.focus()}
              >
                <DockIcon diary={diary} shape="connections" />
                Focus
              </button>
              <button
                type="button"
                id="menu"
                hidden={!diary.browsing}
                aria-haspopup="dialog"
                onClick={() => openMenu(diary)}
              >
                <DockIcon diary={diary} shape="filters" />
                Menu
              </button>
              <WriteButton diary={diary} />
            </>
          )}
        </div>
      </footer>
      <Warning diary={diary} />
    </>
  );
}

// ---------- buttons; the theme decides where they stand ----------
type Props = { diary: Diary };
const DockIcon = ({ diary, shape }: Props & { shape: Shape }) =>
  diary.display.cloud ? <Glyph shape={shape} /> : null;

function Places({ diary }: Props) {
  const { browsing, frosted } = diary;
  return (
    <>
      <button
        type="button"
        id="sheet"
        aria-pressed={frosted ? !browsing : undefined}
        onClick={() => diary.open(diary.writing)}
      >
        <DockIcon diary={diary} shape="margin" />
        Sheet
      </button>
      <button
        type="button"
        id="journal"
        aria-pressed={frosted ? browsing : undefined}
        onClick={() => diary.day("")}
      >
        <DockIcon diary={diary} shape="book" />
        Journal
      </button>
    </>
  );
}
const WriteButton = ({ diary }: Props) => (
  <button
    type="button"
    id="new"
    title="New entry"
    aria-label="Write"
    onClick={(e) => {
      const button = e.currentTarget;
      if (diary.display.cloud && !stillness().matches) {
        button.classList.remove("lit");
        void button.offsetWidth; // lets the glint start again
        button.classList.add("lit");
      }
      diary.write();
    }}
  >
    {diary.frosted ? <Glyph shape="plus" /> : "＋ Write"}
  </button>
);
function SoundButton({ diary }: Props) {
  const playing = useSound() !== "off";
  return (
    <button
      type="button"
      id="sound"
      aria-label="Sound"
      title="Sound"
      aria-haspopup="dialog"
      data-playing={playing || undefined}
      onClick={() => openSound(diary)}
    >
      <Glyph shape={playing ? "sounding" : "sound"} />
    </button>
  );
}
function NightButton({ diary }: Props) {
  const { dark, frosted } = diary;
  const name = dark ? "Day" : "Night";
  return (
    <button
      type="button"
      id="theme"
      aria-label={name}
      title={name}
      onClick={(ev) => {
        const el = ev.currentTarget.querySelector("svg") ?? ev.currentTarget;
        diary.toggleNight();
        if (!stillness().matches)
          el.animate(
            [
              { transform: "rotate(-38deg) scale(0.84)", opacity: 0.55 },
              { transform: "none", opacity: 1 },
            ],
            { duration: 360, easing: settle },
          );
      }}
    >
      {frosted ? <Glyph shape={dark ? "sun" : "moon"} /> : dark ? "☼ Day" : "☾ Night"}
    </button>
  );
}

// ---------- the date ----------
function DateAndWeek({ diary }: Props) {
  const { browsing, data, display } = diary;
  const week = useRef<HTMLDivElement>(null);
  const shown = useRef("");
  const day = browsing ? (isDay(diary.period) ? diary.period : today()) : data.date;
  const headline = !!display.cloud || roomy();
  // The week from Monday, or the days on both sides of the date itself.
  const around = roomy() && display.header === "days";
  const label = longDate(day, { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  useLayoutEffect(() => {
    if (around && shown.current && shown.current !== day && !stillness().matches)
      week.current!.animate(
        [
          { opacity: 0, transform: `translateX(${shown.current < day ? 28 : -28}px)` },
          { opacity: 1, transform: "none" },
        ],
        { duration: 460, easing: settle },
      );
    shown.current = day;
  }, [around, day]);

  const dates = new Set(diary.entries.filter((e) => !diary.leftOut(e)).map((e) => e.date));
  const first = new Date(day + "T12:00");
  first.setDate(first.getDate() - (around ? 3 : (first.getDay() + 6) % 7));
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(first);
    date.setDate(first.getDate() + i);
    return { date, letter: "MTWTFSS"[i], value: date.toLocaleDateString("sv-SE") };
  }).filter(({ value }) => !(around && value === day));
  const sectionLead = browsing && !isDay(diary.period);
  return (
    <>
      <button
        type="button"
        id="date"
        aria-label={"Calendar · " + label}
        onClick={() => openCalendar(diary, day, true)}
      >
        <Glyph shape="down" />
        {sectionLead ? (
          <>
            {diary.view}
            {headline && (
              <small>
                <span>{longDate(day, { day: "numeric", month: "long", year: "numeric" })}</span>
              </small>
            )}
          </>
        ) : headline ? (
          <>
            {longDate(day, { day: "numeric", month: "long" })}
            <small>
              <span>{longDate(day, { weekday: "long" })}</span>
              <i> · </i>
              <span>{day.slice(0, 4) + (!browsing && data.time ? " · " + data.time : "")}</span>
            </small>
          </>
        ) : (
          label
        )}
      </button>
      <div id="week" role="group" aria-label="Entries by day" ref={week}>
        {days.map(({ date, letter, value }, i) => {
          const recorded = dates.has(value);
          return (
            <button
              type="button"
              key={i}
              className={recorded ? "recorded" : undefined}
              aria-label={
                date.toLocaleDateString("en-GB", { dateStyle: "full" }) +
                (recorded ? ", with entries" : "")
              }
              aria-current={value === day ? "date" : undefined}
              onClick={() => diary.day(value)}
            >
              {around ? (
                <>
                  {date.getDate()}
                  <small>{date.toLocaleDateString("en-GB", { weekday: "short" })}</small>
                </>
              ) : (
                <>
                  {letter}
                  <span>{date.getDate()}</span>
                </>
              )}
            </button>
          );
        })}
      </div>
    </>
  );
}

// ---------- saving ----------
function Sync({ diary }: Props) {
  const { status, trouble } = useNotice(diary);
  const btn = useRef<HTMLButtonElement>(null);
  const prev = useRef(status.state);
  useLayoutEffect(() => {
    if (prev.current === "saving" && status.state === "saved" && !trouble && !stillness().matches) {
      btn.current?.animate(
        [
          { transform: "scale(0.95)", opacity: 0.65 },
          { transform: "scale(1.03)", opacity: 1, offset: 0.45 },
          { transform: "none", opacity: 1 },
        ],
        { duration: 420, easing: settle },
      );
    }
    prev.current = status.state;
  }, [status.state, trouble]);
  return (
    <button
      ref={btn}
      type="button"
      id="sync"
      aria-live="polite"
      data-state={trouble ? "error" : status.state}
      disabled={!status.conflicts}
      onClick={() => openConflict(diary)}
    >
      {trouble || status.label}
    </button>
  );
}
function Warning({ diary }: Props) {
  const { status, trouble } = useNotice(diary);
  const safe = status.localSaving && !trouble;
  useLayoutEffect(() => {
    if (safe) return;
    const stay = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    addEventListener("beforeunload", stay);
    return () => removeEventListener("beforeunload", stay);
  }, [safe]);
  return (
    <button type="button" id="warning" hidden={safe} onClick={() => openUnsaved(diary)}>
      Unsaved · Copy journal
    </button>
  );
}
