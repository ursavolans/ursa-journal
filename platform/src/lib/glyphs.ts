// Interface icons, carried over from journal.js.
export const glyphs = {
  sun: "M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0",
  moon: "M20 15a9 9 0 0 1-11-11 9 9 0 1 0 11 11Z",
  title: "M4 6V4h16v2M12 4v16m-4 0h8",
  keep: "M6 4Q6 3 7 3H17Q18 3 18 4V21L12 17 6 21Z",
  photo:
    "M3 5Q3 4 5 4H19Q21 4 21 6V18Q21 20 19 20H5Q3 20 3 18ZM3 17l5-5 3 3 5-6 5 6M10 8a1.4 1.4 0 1 1-2.8 0 1.4 1.4 0 1 1 2.8 0",
  collect: "M3 6h7l2 2h9v12H3Z",
  connections: "M12 2C11 9 9 11 2 12C9 13 11 15 12 22C13 15 15 13 22 12C15 11 13 9 12 2Z",
  remove: "M4 6h16M9 6V3h6v3m-9 0 1 15h10l1-15m-8 4v7m4-7v7",
  plus: "M4 12h16M12 4v16",
  down: "M6 9l6 6 6-6",
  book: "M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15",
  topics: "M3 4h9l9 9-8 8-10-10ZM8 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0",
  margin: "M4 20l4-1L21 6l-3-3L5 16Zm11-14 3 3M12 20h9",
  calendar: "M4 5h16v16H4ZM8 3v4m8-4v4M4 10h16M8 14h2m4 0h2m-8 3h2",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6",
  filters:
    "M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0m7 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0",
  appearance: "M16 4a9 9 0 1 0 4 12A9 9 0 0 1 16 4ZM19 4v6m-3-3h6",
  shuffle:
    "M3 7h3c5 0 6 10 11 10h4M3 17h3c2 0 3.300-1.600 4.500-3.500M13 9c1-1.200 2.300-2 4-2h4M18 4l3 3-3 3M18 14l3 3-3 3",
  sound: "M4 9.5v5h3.5l5 4v-13l-5 4Z",
  sounding: "M4 9.5v5h3.5l5 4v-13l-5 4ZM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11",
  mute: "M4 9.5v5h3.5l5 4v-13l-5 4ZM16 9.5l5 5m0-5-5 5",
  rain: "M8 3l-2 5M14 3l-2 5M20 3l-2 5M6 13l-2 5M12 13l-2 5M18 13l-2 5",
  wind: "M3 9h10a2.5 2.5 0 1 0-2.5-2.5M3 13h14.5a2.8 2.8 0 1 1-2.8 2.8M3 17h7",
  warmth:
    "M12 3c.5 4 5.5 6 5.5 11a5.5 5.5 0 0 1-11 0c0-2 1-3.5 2.2-4.6.3 1.5.9 2.2 1.8 2.6C10.2 8.8 10.5 5.5 12 3Z",
  check: "M5 12l5 5 10-11",
  more: "M5 12h.01M12 12h.01M19 12h.01",
} as const;
export type Shape = keyof typeof glyphs;
