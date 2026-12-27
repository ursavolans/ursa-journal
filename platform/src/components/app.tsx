// The page of the diary.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Diary, openDiary, useDiary } from "~/data/diary";
import { Air, useChrome, useLake, useSettling } from "./air";
import { Header } from "./frame";
import { Palette } from "./palette";
import { Dialog, roomy, textSize, sheetWidth } from "./panels";
import { Browse } from "./reading";
import { isBeside, Sheet } from "./sheet";
import { stillness } from "./surface";

export function App() {
  const [diary, setDiary] = useState<Diary | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    openDiary().then(setDiary, (error) => {
      if (error?.status === 401) return location.replace("/login");
      console.error(error);
      setFailed(true);
    });
  }, []);
  if (failed) return "Could not open journal. Check your connection and reload.";
  return diary ? (
    <Paper diary={diary} />
  ) : (
    <p role="status" style={{ padding: "40vh 24px 0", textAlign: "center" }}>
      Opening your journal…
    </p>
  );
}

function Paper({ diary }: { diary: Diary }) {
  useDiary(diary);
  const paper = useRef<HTMLElement>(null);
  const { display: d, frosted } = diary;
  const settled = useSettling(diary);
  const refused = useLake(diary, paper);
  useListeners(diary);
  useKeyboardBar();
  useType(diary);

  const look = [
    frosted && "frosted",
    d.cloud && "cloud",
    diary.dark && "dark",
    !d.cloud && (frosted ? d.frostPlain || refused : d.plain) && "plain",
    isBeside(diary) && "beside",
    frosted && d.header === "week" && "head-week",
    frosted && d.header === "days" && "head-days",
    d.cloud && d.windowLight === true && "window-light",
  ]
    .filter(Boolean)
    .join(" ");
  useChrome(diary, paper, look);
  return (
    <article
      ref={paper}
      className={look + (settled ? " settled" : "") + (diary.quiet ? " quiet" : "")}
      data-light={d.cloud ? diary.sky : undefined}
      data-margin={d.marginStyle || "side"}
      style={
        {
          "--reading-width": sheetWidth(d) + "px",
          "--size": textSize(d) + "px",
          "--az": (d.azimuth ?? 68) / 100,
        } as React.CSSProperties
      }
    >
      <Air diary={diary} />
      <Header diary={diary} />
      <div id="pane">
        <div className="diffused" aria-hidden="true">
          <canvas id="haze" />
        </div>
        <Browse diary={diary} />
        <Sheet diary={diary} headline={!!d.cloud || roomy()} />
      </div>
      <Palette diary={diary} />
      <Dialog diary={diary} />
    </article>
  );
}

function useListeners(diary: Diary) {
  useLayoutEffect(() => {
    const stop = new AbortController();
    document.addEventListener(
      "pointerdown",
      (e) => {
        const target = e.target as Element;
        if (!diary.held || !target.closest("#page,#palette,#thread")) diary.wake();
        if (!target.closest("#palette,#rail")) diary.hide();
      },
      stop,
    );
    document.addEventListener(
      "keydown",
      (e) => {
        if (e.key !== "Escape") return;
        diary.hide();
        diary.wake();
      },
      stop,
    );
    document.addEventListener("pointermove", (e) => diary.pointerMoved(e), stop);
    document.addEventListener("selectionchange", () => !diary.browsing && diary.selected(), stop);
    addEventListener(
      "resize",
      () => {
        diary.hide();
        diary.draw();
      },
      stop,
    );
    stillness().addEventListener("change", () => diary.draw(), stop);
    return () => stop.abort();
  }, [diary]);
}

/**
 * With a hardware keyboard iPadOS floats a bar with B / I / U over the bottom of the page. Only the
 * visual viewport tells how much it covers; `--bar` lifts the dock by that. An on-screen keyboard
 * takes far more, and the dock stays under it. Scrolling may slide fixed things up by the same
 * height; the lift then shrinks by as much, frame by frame, and the dock stays where it is.
 */
function useKeyboardBar() {
  useLayoutEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const root = document.documentElement;
    const place = () => {
      const taken = root.clientHeight - view.height;
      const shown = view.scale === 1 && taken > 8 && taken <= 120;
      const bar = shown ? Math.max(0, Math.round(taken - view.offsetTop)) : 0;
      const value = bar + "px";
      if (root.style.getPropertyValue("--bar") !== value) root.style.setProperty("--bar", value);
      if (shown) root.style.setProperty("--dock-edge", "0px");
      else root.style.removeProperty("--dock-edge");
    };
    // The viewport's own events come late while the page is moving, so it is read on every frame.
    let frame = 0;
    let until = 0;
    const step = () => {
      place();
      frame = performance.now() < until ? requestAnimationFrame(step) : 0;
    };
    const follow = () => {
      until = performance.now() + 400;
      frame ||= requestAnimationFrame(step);
    };
    const stop = new AbortController();
    view.addEventListener("resize", place, stop);
    view.addEventListener("scroll", place, stop);
    addEventListener("scroll", follow, { passive: true, signal: stop.signal });
    addEventListener("touchmove", follow, { passive: true, signal: stop.signal });
    place();
    return () => {
      stop.abort();
      cancelAnimationFrame(frame);
    };
  }, []);
}

/**
 * A face loads only once its script appears on the page. Asks for Latin and Cyrillic up front, so
 * marks are never left where a fallback face put them.
 */
function useType(diary: Diary) {
  const { cloud, frost } = diary.display;
  useEffect(() => {
    const el = diary.surface.rich?.view.dom ?? diary.surface.field ?? document.body;
    const { fontFamily } = getComputedStyle(el);
    const faces = innerWidth > 650 ? [fontFamily, "Pen"] : [fontFamily];
    const draw = () => diary.draw();
    void Promise.all(
      faces.flatMap((face) => ["a", "Я"].map((text) => document.fonts.load("18px " + face, text))),
    ).then(draw, draw);
    void document.fonts.ready.then(draw);
    if (
      "serviceWorker" in navigator &&
      (location.protocol === "https:" || location.hostname === "localhost")
    ) {
      void navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, [diary, cloud, frost]);
}
