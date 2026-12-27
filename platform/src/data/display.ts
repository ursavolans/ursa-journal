// How the diary looks on this device. Kept in the browser under the live diary's key, so a device
// keeps its theme and entry skies after the switch. Never sent to the server.
export type Theme = "basic" | "frost" | "cloud";
export type Display = {
  dark?: boolean;
  cloud?: boolean;
  sky?: string;
  skyMemory?: boolean;
  skies?: Record<string, string>;
  windowLight?: boolean;
  azimuth?: number;
  frost?: boolean;
  frostNight?: boolean;
  frostPlain?: boolean;
  size?: number;
  width?: number;
  header?: "date" | "week" | "days";
  marginStyle?: "side" | "compact" | "cards" | "below";
  plain?: boolean;
};
const KEY = "ursa.display";
const FIELDS = [
  "dark",
  "cloud",
  "sky",
  "skyMemory",
  "skies",
  "windowLight",
  "azimuth",
  "frost",
  "frostNight",
  "frostPlain",
  "size",
  "width",
  "header",
  "marginStyle",
  "plain",
] as const;

export function loadDisplay(): Display {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "{}") ?? {};
  } catch {
    return {};
  }
}
export function saveDisplay(d: Display) {
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(FIELDS.map((f) => [f, d[f]]))));
  } catch {}
}

export const skyNames: Record<string, string> = {
  mesh: "Mist",
  sky: "Sky",
  grove: "Grove",
  rain: "Rain",
  dawn: "Dawn",
  dusk: "Dusk",
  night: "Night",
  water: "Water",
  aurora: "Aurora",
  snow: "Snow",
};
export const darkSkies = ["night", "dusk", "aurora"];
/** iOS paints the status bar area with theme-color: the colour each sky has at its top edge. */
export const skyChrome: Record<string, string> = {
  mesh: "#cddbf0",
  sky: "#d5dce8",
  grove: "#becba8",
  rain: "#a6bac6",
  dawn: "#8cbed6",
  dusk: "#1f2e51",
  night: "#546382",
  water: "#87c7cf",
  aurora: "#4b729a",
  snow: "#c5ccd9",
};
export function skyFor(d: Display, entryId?: string) {
  const value = (d.skyMemory && entryId && d.skies?.[entryId]) || d.sky;
  return value && Object.hasOwn(skyNames, value) ? value : "mesh";
}
