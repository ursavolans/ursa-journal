// The living background: the air of Cloud with its ten skies, and the lake of Frosted Light.
import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import type { Diary } from "~/data/diary";
import { skyChrome } from "~/data/display";
import { drawLake } from "~/lib/lake";
import morning from "../../../studies/cloud/morning.webp?url";
import { stillness } from "./surface";

const weather = [
  [4, 62, 7],
  [9, 70, 11],
  [13, 65, 4],
  [32, 4, 6],
  [52, 56, 5],
  [57, 7, 12],
  [62, 13, 4],
  [73, 70, 17],
  [80, 78, 6],
  [93, 62, 9],
  [89, 75, 5],
  [22, 66, 4],
] as const;

export function Air({ diary }: { diary: Diary }) {
  const { cloud } = diary.display;
  const pictured = useRef(false);
  if (cloud && ["night", "sky"].includes(diary.sky)) pictured.current = true;
  return (
    <div className="air" aria-hidden="true">
      <img src={pictured.current ? morning : undefined} alt="" />
      <div className="window">
        <div className="panes" />
      </div>
      <div className="horizon">
        <svg viewBox="0 0 400 80" preserveAspectRatio="none">
          <path d="M400 24Q388 36 360 35T313 46L173 55Q312 53 400 44Z" />
          <path d="M0 13Q18 19 41 30T116 44L240 55Q80 48 0 38Z" />
          <path d="M400 50Q356 47 340 55L210 62L400 57ZM0 49L155 58L0 56Z" />
        </svg>
      </div>
      <div className="weather">
        {weather.map(([left, top, width]) => (
          <i key={left} style={{ left: `${left}%`, top: `${top}%`, width }} />
        ))}
      </div>
      <div className="motes">
        {Array.from({ length: 7 }, (_, i) => (
          <i key={i} />
        ))}
      </div>
    </div>
  );
}

/** A new sky comes up softly, lives for 24 seconds and then rests. */
export function useSettling(diary: Diary) {
  const sky = diary.display.cloud ? diary.sky : null;
  const still = stillness().matches;
  const [settled, setSettled] = useState<string | null>(null);
  useLayoutEffect(() => {
    setSettled(null);
    if (!sky || still) return;
    const reveal = document
      .querySelector(".air")!
      .animate([{ opacity: 0.12 }, { opacity: 1 }], { duration: 580, easing: "ease-out" });
    const timer = setTimeout(() => setSettled(sky), 24000);
    return () => {
      clearTimeout(timer);
      reveal.cancel();
    };
  }, [sky, still]);
  return !!sky && settled === sky;
}

/** Draws the lake when its size or hour changes. Returns whether the device refused the canvas. */
export function useLake(diary: Diary, paper: RefObject<HTMLElement | null>) {
  const { cloud, frost, frostPlain, frostNight } = diary.display;
  const shown = !!frost && !cloud && !frostPlain;
  const night = !!frostNight;
  const [refused, refuse] = useState(false);
  const last = useRef("");
  useLayoutEffect(() => {
    if (!shown || refused) return;
    const canvas = document.querySelector<HTMLCanvasElement>("#lake")!;
    const haze = document.querySelector<HTMLCanvasElement>("#haze")!;
    const align = () => {
      haze.style.translate = `0 ${scrollY}px`;
    };
    const render = () => {
      align();
      const key = [canvas.clientWidth, canvas.clientHeight, night].join(":");
      if (last.current === key) return;
      last.current = key;
      // A low-memory device may refuse a canvas. The diary then stands on a solid surface.
      try {
        const grain = drawLake(canvas, haze, night);
        if (grain) paper.current!.style.setProperty("--grain", grain);
      } catch {
        refuse(true);
      }
    };
    const sized = new ResizeObserver(render);
    sized.observe(canvas);
    addEventListener("scroll", align, { passive: true });
    render();
    return () => {
      sized.disconnect();
      removeEventListener("scroll", align);
    };
  }, [shown, night, refused, paper]);
  return refused && shown;
}

/** iOS paints the status bar area with theme-color, and the page edge shows when it is pulled. */
export function useChrome(diary: Diary, paper: RefObject<HTMLElement | null>, look: string) {
  const sky = diary.display.cloud ? diary.sky : null;
  useLayoutEffect(() => {
    const style = getComputedStyle(paper.current!);
    let color = sky ? skyChrome[sky]! : style.backgroundColor;
    if (color === "rgba(0, 0, 0, 0)") color = style.getPropertyValue("--bg").trim() || "#f3ebe0";
    document.documentElement.style.background = color;
    paper.current!.style.setProperty("--chrome", color);
    let meta = document.querySelector<HTMLMetaElement>("meta[name=theme-color]");
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "theme-color";
      document.head.append(meta);
    }
    meta.content = color;
  }, [sky, paper, look]);
}
