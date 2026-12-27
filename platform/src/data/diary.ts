// What is on the screen now, and everything a person can do with it. Screens read this object and
// call its methods; it changes the entries (journal.ts) and tells the screens to draw again.
// Entries are plain objects changed in place, so the screens follow a version number.
import { type ReactNode, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { Surface } from "~/components/surface";
import { diffSpan, rebase, rebasePos } from "~/lib/anchors";
import type { ParsedImportEntry } from "~/lib/import";
import { enqueuePhoto, listQueuedPhotos, removeQueuedPhoto } from "~/lib/photo-queue";
import { icons, movePhoto } from "~/lib/text";
import { darkSkies, type Display, loadDisplay, saveDisplay, skyFor } from "./display";
import {
  clean,
  type Collection,
  type Comment,
  dreamKey,
  type Entry,
  has,
  Journal,
  norm,
  type Note,
  type PhotoLayout,
  type Practice,
  practiceKey,
  timeNow,
  today,
} from "./journal";
import { type JournalStore, openJournal, type Status } from "./journal-store";

export type Range = { start: number; end: number };
export type Back = (() => void) | null;
export type View =
  | "Journal"
  | "Topics"
  | "Marginalia"
  | "Collections"
  | "Connections"
  | "Practices";
/** `body` is drawn inside the dialog; `serial` makes every opening a new one. */
export type Panel = { title: string; className: string; body: ReactNode; serial: number };
export type Palette = { note: Note; anchor: DOMRect; open: boolean };

export const isEmptyEntry = (e: Entry) =>
  !e.text.trim() &&
  !e.title &&
  !e.photo &&
  !e.photos.length &&
  !e.tags.length &&
  !e.notes.length &&
  !e.keep &&
  !e.practice;

export class Diary {
  readonly surface = new Surface();
  display: Display = loadDisplay();
  excluded: string[];
  data: Entry;
  /** The sheet that "Sheet" returns to. */
  writing: Entry;
  returnTo: Back = null;
  /** The reading views instead of the sheet. */
  browsing = false;
  view: View = "Journal";
  selection: string[] = [];
  period = "";
  query = "";
  dreamOnly = false;
  signFilter = "";
  overview = false;
  origin: Back = null;
  shuffle = 0;
  arriving = false;
  cameFrom: { period: string; offset: number } | null = null;
  feedKey = 0;
  topicQuery = "";
  marginFilter = "";
  marginYear = "";
  collection: Collection | null = null;
  practiceView: Practice | null = null;
  promptsHidden = false;
  skyRows: Entry[] = [];
  skyBack: Back = null;
  /** The entry whose links are shown, if Connections was opened from one. */
  skyFrom: Entry | null = null;

  /** Controls fade while writing. `held`: Focus, until Escape or a tap outside the page. */
  quiet = false;
  held = false;
  private rest: { x: number; y: number } | null = null;

  palette: Palette | null = null;
  /** The passage opened from its sign, and the one lit up under the pointer. */
  active: Note | null = null;
  lit: Note | null = null;
  /** A sign that has just been set arrives once. */
  newSign: { note: Note; kind: string; at: number } | null = null;
  panel: Panel | null = null;
  dialog: HTMLDialogElement | null = null;
  photoState = new WeakMap<Entry, string>();
  /** What the store says about saving; `trouble` outweighs it. */
  notice: { status: Status; trouble: string };

  private deferred = false;
  private flushingPhotos = false;
  private closing?: ReturnType<typeof setTimeout>;
  private serial = 0;
  private version = 0;
  private listeners = new Set<() => void>();

  constructor(
    readonly store: JournalStore,
    readonly journal: Journal,
  ) {
    this.excluded = [...journal.defaults];
    this.data = this.writing = journal.blank();
    this.notice = { status: store.status(), trouble: "" };
    store.on("change", (ev) => ev.origin === "remote" && this.reload());
    store.on("status", (s: Status) => {
      this.notice = { ...this.notice, status: s };
      this.notify();
      if (this.deferred && !s.pending) this.reload();
      if (s.state !== "offline" && !s.pending) void this.flushPhotoQueue();
    });
    if (typeof window !== "undefined") {
      window.addEventListener("online", () => void this.flushPhotoQueue());
    }
    void this.hydrateQueuedPhotos();
    const failed = (trouble: string) => () => {
      this.notice = { ...this.notice, trouble };
      this.notify();
    };
    store.on("signed-out", failed("Signed out"));
    for (const event of ["error", "protected", "exists", "rolled-back"] as const)
      store.on(event, failed("Not saved"));
  }

  // ---------- drawing ----------
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  /** Draws at once: what follows may measure the page. */
  draw() {
    this.version++;
    this.notify();
  }
  /** Only the parts that follow `lit` or `notice` draw again; the sheet is not measured anew. */
  private notify() {
    flushSync(() => this.listeners.forEach((fn) => fn()));
  }

  get frosted() {
    return !!(this.display.cloud || this.display.frost);
  }
  /** The sky over what is open now. */
  get sky() {
    return skyFor(this.display, this.browsing ? undefined : this.data.id);
  }
  get dark() {
    const { display: d } = this;
    return d.cloud ? darkSkies.includes(this.sky) : !!(d.frost ? d.frostNight : d.dark);
  }
  toggleNight() {
    const { display: d } = this;
    if (d.cloud) this.chooseSky(this.dark ? "mesh" : "night");
    else if (d.frost) this.show({ frostNight: !d.frostNight });
    else this.show({ dark: !d.dark });
  }

  get entries() {
    return this.journal.entries;
  }
  get known() {
    return this.entries.includes(this.data);
  }
  leftOut = (e: Entry) =>
    this.excluded.some((n) =>
      n === dreamKey
        ? e.dream
        : n.startsWith("\0practice:")
          ? e.practice === n.slice("\0practice:".length)
          : has(e, n),
    );
  matches = (e: Entry) => {
    const [from, to] = this.period.split("/") as [string, string?];
    return (
      (to ? e.date >= from && e.date <= to : e.date.startsWith(from)) &&
      this.selection.every((n) => has(e, n)) &&
      (!this.dreamOnly || !!e.dream) &&
      (!this.signFilter || e.notes.some((n) => icons(n).includes(this.signFilter))) &&
      !this.leftOut(e) &&
      norm(
        [
          e.text,
          e.title || "",
          ...this.journal.topics([e]),
          ...e.notes.flatMap((n) => n.comments?.map((c) => c.text) || []),
        ].join(" "),
      ).includes(norm(this.query))
    );
  };

  // ---------- keeping ----------
  save() {
    const { data, entries } = this;
    if (
      !entries.includes(data) &&
      (data.text || data.tags.length || data.photo || data.photos.length || data.title || data.keep)
    ) {
      entries.unshift(data);
      this.rememberSky();
    }
    if (!data.time && entries.includes(data)) {
      data.date = today();
      data.time = timeNow();
    }
    this.journal.sync();
  }
  private rememberSky() {
    const { display: d, data } = this;
    if (!d.cloud || !d.skyMemory || d.skies?.[data.id]) return;
    (d.skies ??= {})[data.id] = skyFor(d, data.id);
    saveDisplay(d);
  }
  /** Changes the look on this device. */
  show(values: Partial<Display>) {
    Object.assign(this.display, values);
    this.draw();
    saveDisplay(this.display);
  }
  /** With Memory Sky an open entry gets its own sky; otherwise all of them share one. */
  chooseSky(name: string) {
    const { display: d } = this;
    if (d.skyMemory && !this.browsing) this.show({ skies: { ...d.skies, [this.data.id]: name } });
    else this.show({ sky: name });
  }
  /** Changes from another device wait while something is open or still being sent. */
  private reload() {
    const { store, data, surface } = this;
    if (
      this.dialog?.open ||
      this.palette?.open ||
      store.status().pending ||
      store.status().conflicts
    ) {
      this.deferred = true;
      return;
    }
    this.deferred = false;
    const wasKnown = this.known;
    const old = data.text;
    const selectionStart = surface.field?.selectionStart ?? 0;
    const selectionEnd = surface.field?.selectionEnd ?? 0;
    this.journal.read();
    if (!this.browsing && wasKnown && !this.known) {
      this.writing = this.journal.blank();
      this.open(this.writing);
      return;
    }
    this.draw();
    if (!this.browsing && !surface.rich && old !== data.text)
      surface.select(selectionStart, selectionEnd);
  }
  catchUp() {
    if (this.deferred) this.reload();
  }
  async resolve(choice: "mine" | "theirs" | "join") {
    const [h] = this.store.conflicts();
    if (h) {
      if (choice === "join" && h.type === "entry") {
        const joined = [h.mine?.text, h.server?.text].filter(Boolean).join("\n\n");
        const doc = h.mine?.doc ? { ...h.mine.doc, tiptap: undefined } : h.mine?.doc;
        await this.store.resolveConflict(h.type, h.id, { ...h.mine, text: joined, doc });
      } else {
        await this.store.resolveConflict(h.type, h.id, choice === "join" ? "mine" : choice);
      }
    }
    this.close();
    this.reload();
  }

  // ---------- where we are ----------
  private discardIfEmpty(next?: Entry) {
    const cur = this.data;
    if (!this.browsing && cur && cur !== next && this.entries.includes(cur) && isEmptyEntry(cur)) {
      this.journal.remove(cur);
      if (this.writing === cur) this.writing = this.journal.blank();
    }
  }
  open(e: Entry, back: Back = null, y = 0) {
    this.discardIfEmpty(e);
    this.hide();
    this.wake();
    document.querySelector("#trace")?.remove();
    this.browsing = false;
    this.data = e;
    this.returnTo = back;
    this.surface.field = this.surface.upper;
    this.surface.before = null;
    this.surface.point = 0;
    this.surface.dot.style.top = "0";
    this.draw();
    scrollTo(0, y);
  }
  /** A new sheet, unless the current one is still blank. */
  write() {
    this.discardIfEmpty();
    if (this.entries.includes(this.writing)) this.writing = this.journal.blank();
    this.open(this.writing);
    this.surface.focus();
  }
  private browseView(view: View, y = 0) {
    this.discardIfEmpty();
    this.hide();
    this.wake();
    this.browsing = true;
    this.view = view;
    this.draw();
    scrollTo(0, y);
  }
  feed(y = 0) {
    this.feedKey++;
    this.browseView("Journal", y);
  }
  /** The feed as it stands now, to come back to. */
  feedHere(): () => void {
    const y = scrollY;
    const { origin, period, query, dreamOnly, signFilter, overview } = this;
    const selection = [...this.selection];
    const excluded = [...this.excluded];
    return () => {
      Object.assign(this, {
        origin,
        selection,
        period,
        query,
        dreamOnly,
        signFilter,
        excluded,
        overview,
      });
      this.feed(y);
    };
  }
  day(date: string) {
    Object.assign(this, {
      selection: [],
      origin: null,
      query: "",
      dreamOnly: false,
      signFilter: "",
      overview: false,
      period: date,
    });
    this.feed();
  }
  topic(name: string, fromSheet = true) {
    if (fromSheet) {
      const { data, returnTo } = this;
      const y = scrollY;
      this.origin = () => this.open(data, returnTo, y);
    }
    this.selection = [name];
    this.overview = false;
    this.feed();
  }
  openTopics(q = "", y = 0) {
    this.topicQuery = q;
    this.browseView("Topics", y);
  }
  openMarginalia(filter = "", year = "", y = 0) {
    this.marginFilter = filter;
    this.marginYear = year;
    this.browseView("Marginalia", y);
  }
  openCollections(c: Collection | null = null, y = 0) {
    this.collection = c;
    this.browseView("Collections", y);
  }
  openPractices(p: Practice | null = null, y = 0) {
    this.practiceView = p;
    this.browseView("Practices", y);
  }
  startPractice(p: Practice) {
    const dest = this.journal.blank();
    dest.practice = p.id;
    this.writing = dest;
    this.promptsHidden = false;
    this.open(dest, this.here());
    this.surface.focus();
  }
  savePractice(p: { id?: string; name: string; prompts: string[] }): Practice | null {
    const name = clean(p.name);
    if (!name) return null;
    const prompts = p.prompts.map((s) => s.trim()).filter(Boolean);
    const existing = p.id ? this.journal.practices.find((x) => x.id === p.id) : undefined;
    if (existing) {
      existing.name = name;
      existing.prompts = prompts;
      this.journal.sync();
      this.draw();
      return existing;
    }
    const created: Practice = { id: this.store.newId(), name, prompts };
    this.journal.practices.push(created);
    this.journal.sync();
    this.draw();
    return created;
  }
  deletePractice(id: string) {
    this.journal.practices = this.journal.practices.filter((p) => p.id !== id);
    const key = practiceKey(id);
    this.excluded = this.excluded.filter((x) => x !== key);
    this.journal.defaults = this.journal.defaults.filter((x) => x !== key);
    if (this.practiceView?.id === id) this.practiceView = null;
    this.journal.sync();
    this.draw();
  }
  importEntries(
    items: ParsedImportEntry[],
    provenance: string,
  ): { added: number; skipped: number } {
    const existing = new Set(
      this.entries
        .map((e) => e.meta?.importHash)
        .filter((h): h is string => typeof h === "string" && h.length > 0),
    );
    const knownTopics = new Map(this.journal.topics().map((t) => [norm(t), t]));
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    let added = 0;
    let skipped = 0;
    for (const item of items) {
      if (existing.has(item.hash)) {
        skipped++;
        continue;
      }
      existing.add(item.hash);
      const tags = item.tags.map((raw) => {
        const key = norm(raw);
        const name = knownTopics.get(key) ?? raw;
        knownTopics.set(key, name);
        return { name, pos: 0 };
      });
      const entry: Entry = {
        id: this.store.newId(),
        text: item.text,
        date: item.date,
        time: item.time,
        writtenAt: `${item.date}T${item.time}:00.000Z`,
        tz,
        title: item.title,
        dream: item.dream,
        tags,
        notes: [],
        photos: [],
        meta: {
          provenance: clean(provenance) || "Archive",
          importSource: item.source,
          importHash: item.hash,
        },
      };
      this.entries.push(entry);
      added++;
    }
    if (added > 0) {
      this.entries.sort((a, b) => (b.date + (b.time || "")).localeCompare(a.date + (a.time || "")));
      this.journal.sync();
      this.draw();
    }
    return { added, skipped };
  }
  /** Stars keep their places as long as the order of `rows` does; new ones go to the end. */
  openConnections(rows: Entry[], back: Back, from: Entry | null = null, y = 0) {
    this.skyRows = rows;
    this.skyBack = back;
    this.skyFrom = from;
    this.browseView("Connections", y);
  }
  openAllConnections(rows: Entry[], back: Back) {
    // The most linked entry of a group is placed first, and the others gather around it.
    const ties = new Map(rows.map((e) => [e, this.journal.neighbors(e).length]));
    const order = [...rows].sort((a, b) => ties.get(b)! - ties.get(a)!);
    this.openConnections(this.journal.chains(order).flat(), back);
  }
  clearFilters() {
    Object.assign(this, {
      selection: [],
      period: "",
      query: "",
      dreamOnly: false,
      signFilter: "",
      excluded: [],
      origin: null,
    });
    this.feed();
  }
  here(): () => void {
    if (this.browsing) {
      const y = scrollY;
      if (this.view === "Journal") return this.feedHere();
      if (this.view === "Topics") {
        const q = this.topicQuery;
        return () => this.openTopics(q, y);
      }
      if (this.view === "Marginalia") {
        const { marginFilter, marginYear } = this;
        return () => this.openMarginalia(marginFilter, marginYear, y);
      }
      if (this.view === "Collections") {
        const { collection } = this;
        return () => this.openCollections(collection, y);
      }
      if (this.view === "Practices") {
        const { practiceView } = this;
        return () => this.openPractices(practiceView, y);
      }
      const rows = [...this.skyRows];
      const { skyBack, skyFrom } = this;
      return () => this.openConnections(rows, skyBack, skyFrom, y);
    }
    const { data, returnTo, surface } = this;
    const y = scrollY;
    const index = surface.field?.selectionStart ?? 0;
    return () => {
      this.open(data, returnTo, y);
      if (!surface.rich) surface.select(index);
    };
  }
  /** Opens an entry, at a passage if there is one, with a way back to this place. */
  jump(e: Entry, n?: Note) {
    const back = this.here();
    this.close();
    this.open(e, back);
    if (!n) return;
    this.surface.select(n.start, n.end);
    this.preview(n);
    const rects = this.surface.rects(n.start, n.end);
    const [r] = rects;
    if (r) {
      scrollBy(0, r.top - innerHeight * 0.35);
      if (
        typeof matchMedia !== "undefined" &&
        !matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        requestAnimationFrame(() => {
          const page = this.surface.page;
          if (!page) return;
          const box = page.getBoundingClientRect();
          const fresh = this.surface.rects(n.start, n.end);
          for (const fr of fresh) {
            const glow = document.createElement("span");
            glow.className = "jump-flash";
            glow.style.left = `${fr.left - box.left - 3}px`;
            glow.style.top = `${fr.top - box.top - 2}px`;
            glow.style.width = `${fr.width + 6}px`;
            glow.style.height = `${fr.height + 4}px`;
            page.appendChild(glow);
            setTimeout(() => glow.remove(), 950);
          }
        });
      }
    }
  }

  // ---------- quiet ----------
  wake() {
    this.held = false;
    this.rest = null;
    if (!this.quiet) return;
    this.quiet = false;
    this.draw();
  }
  focus() {
    this.surface.focus();
    this.held = this.quiet = true;
    this.draw();
  }
  /** A small movement of the pointer does not bring the controls back. */
  pointerMoved(e: PointerEvent) {
    if (this.held || !this.quiet || !(e.movementX || e.movementY)) return;
    this.rest ??= { x: e.clientX, y: e.clientY };
    if (Math.hypot(e.clientX - this.rest.x, e.clientY - this.rest.y) > 24) this.wake();
  }

  // ---------- writing ----------
  typedRich(text: string, tiptap: Record<string, unknown>) {
    const { data, journal } = this;
    const old = data.text;
    const words = old !== text;
    if (words) {
      const span = diffSpan(old, text);
      let start = span.from;
      let end = old.length;
      for (
        let tail = text.length;
        end > start && tail > start && old[end - 1] === text[tail - 1];
        tail--
      )
        end--;
      const moved = rebase(old, text, data.notes as any[]) as (Note & { removed?: true })[];
      const spoken = (n: Note) => n.comments?.length || n.links?.length || journal.collected(n);
      if (
        moved.some((n) => n.removed && spoken(n)) &&
        !confirm("Detach this passage? Its discussion and links will stay on the server.")
      ) {
        this.draw();
        return;
      }
      data.notes = moved.filter((n) => !n.removed);
      for (const t of data.tags) t.pos = rebasePos(old, text, t.pos);
      movePhoto(data, start, end, text.length - old.length, text);
      data.text = text;
    }
    data.doc = { ...data.doc, tiptap };
    document.querySelector("#trace")?.remove();
    // Formatting leaves the passage selected, so its palette stays for the next choice.
    if (words) {
      this.rest = null;
      this.quiet = true;
      this.hide();
      this.lit = null;
    }
    this.save();
    this.draw();
  }
  selectedRich(start: number, end: number, rect: DOMRect | null) {
    if (this.active) return;
    if (start === end) {
      if (this.palette?.open) this.hide();
      return;
    }
    if (!this.data.text.slice(start, end).trim()) return;
    if (this.palette?.open && this.palette.note.start === start && this.palette.note.end === end)
      return;
    if (!this.held) this.wake();
    if (rect) this.mark({ start, end }, rect);
  }
  typed() {
    const { data, surface, journal } = this;
    if (!surface.field) return;
    const old = data.text;
    const text = surface.field.value;
    // The caret tells where the edit began when the letters around it repeat.
    const span = diffSpan(old, text);
    let start = Math.min(span.from, surface.before ?? old.length);
    let end = old.length;
    for (
      let tail = text.length;
      end > start && tail > start && old[end - 1] === text[tail - 1];
      tail--
    )
      end--;
    const moved = rebase(old, text, data.notes as any[]) as (Note & { removed?: true })[];
    const spoken = (n: Note) => n.comments?.length || n.links?.length || journal.collected(n);
    surface.before = null;
    if (
      moved.some((n) => n.removed && spoken(n)) &&
      !confirm("Detach this passage? Its discussion and links will stay on the server.")
    ) {
      surface.field.value = old;
      this.draw();
      return;
    }
    data.notes = moved.filter((n) => !n.removed);
    for (const t of data.tags) t.pos = rebasePos(old, text, t.pos);
    movePhoto(data, start, end, text.length - old.length, text);
    data.text = text;
    document.querySelector("#trace")?.remove();
    this.rest = null;
    this.quiet = true;
    this.hide();
    this.lit = null;
    this.save();
    this.draw();
  }

  // ---------- marks ----------
  /** The selection as it is now: a passage opens the palette, a caret closes it. */
  selected = () => {
    const { surface } = this;
    const { field } = surface;
    if (!field || document.activeElement !== field || this.active) return;
    const { selectionStart: start, selectionEnd: end } = field;
    if (start === end) {
      if (this.palette?.open) this.hide();
      return;
    }
    if (!field.value.slice(start, end).trim()) return;
    if (this.palette?.open && this.palette.note.start === start && this.palette.note.end === end)
      return;
    if (!this.held) this.wake();
    const [rect] = surface.rects(start, end);
    if (rect) this.mark({ start, end }, rect);
  };
  mark(range: Range, anchor: DOMRect) {
    clearTimeout(this.closing);
    const note = this.data.notes.find((n) => n.start === range.start && n.end === range.end);
    this.palette = { note: note || { start: range.start, end: range.end }, anchor, open: true };
    this.draw();
  }
  /** The paragraph beside the margin dot. */
  paragraph() {
    const { text } = this.data;
    const { point, add } = this.surface;
    const start = text.lastIndexOf("\n", point - 1) + 1;
    let end = text.indexOf("\n", point);
    if (end < 0) end = text.length;
    if (end > start) this.mark({ start, end }, add.getBoundingClientRect());
  }
  /** Opens the palette for a marked passage, bringing it into view first. */
  inspect(note: Note) {
    this.hide();
    this.active = this.lit = note;
    this.draw();
    const line = () => this.surface.rects(note.start, note.end)[0]!;
    const { top, bottom } = line();
    if (top < 70 || bottom > innerHeight - 60) {
      scrollBy(0, top - innerHeight / 2);
      requestAnimationFrame(() => this.active === note && this.mark(note, line()));
      return;
    }
    this.mark(note, line());
  }
  /** Closes the palette. It fades for a moment before it is gone. */
  hide() {
    if (!this.palette && !this.active) return;
    clearTimeout(this.closing);
    if (this.palette) {
      this.palette = { ...this.palette, open: false };
      this.closing = setTimeout(() => {
        this.palette = null;
        this.draw();
        this.catchUp();
      }, 200);
    }
    if (this.active) this.active = this.lit = null;
    this.draw();
  }
  preview(note: Note | null) {
    if (this.lit === note) return;
    this.lit = note;
    this.notify();
  }
  /** Keeps a changed passage; one that carries nothing any more disappears. */
  commit(e: Entry, n: Note) {
    e.notes = e.notes.filter((a) => a !== n);
    if (
      icons(n).length ||
      n.color ||
      n.under ||
      n.bold ||
      n.italic ||
      n.blockquote ||
      n.url ||
      this.journal.collected(n)
    )
      e.notes.push(n);
    this.lit = this.active;
    this.save();
    this.draw();
  }
  toggle(note: Note, kind: string) {
    if (kind === "under") note.under = !note.under;
    else if (kind === "gold" || kind === "blue") note.color = note.color === kind ? null : kind;
    else note.sign = note.sign === kind ? null : kind;
    if (note.sign === kind) this.newSign = { note, kind, at: performance.now() };
    this.commit(this.data, note);
  }
  /** Turns every line of the passage into a list item. */
  list(note: Note, prefix: string) {
    const { data, surface } = this;
    if (surface.rich) {
      if (prefix === "• ") surface.rich.chain().focus().toggleBulletList().run();
      else surface.rich.chain().focus().toggleOrderedList().run();
      return;
    }
    if (!surface.field) return;
    const from = data.text.lastIndexOf("\n", note.start - 1) + 1;
    const at = [from];
    for (let i = from; i < note.end - 1; i++) if (data.text[i] === "\n") at.push(i + 1);
    at.reverse().forEach((p, i) => {
      surface.before = p;
      surface.field!.setRangeText(prefix === "• " ? prefix : `${at.length - i}. `, p, p);
      this.typed();
    });
  }
  link(e: Entry, n: Note, dest: Entry) {
    (n.links ??= []).push(dest.id);
    this.commit(e, n);
    this.jump(dest);
  }
  continueFrom(e: Entry, n: Note) {
    const dest = this.journal.blank();
    dest.time = timeNow();
    (n.continued ??= []).push(dest.id);
    this.entries.unshift(dest);
    this.writing = dest;
    this.link(e, n, dest);
    this.surface.focus();
    (this.surface.rich?.view.dom ?? this.surface.field)?.scrollIntoView({ block: "center" });
  }
  comment(e: Entry, n: Note, text: string) {
    if (!text.trim()) return;
    (n.comments ??= []).push({ text: text.trim(), date: today() });
    this.commit(e, n);
    this.close();
  }
  editComment(e: Entry, n: Note, c: Comment, text: string) {
    const trimmed = text.trim();
    if (!trimmed) return;
    c.text = trimmed;
    this.commit(e, n);
  }
  deleteComment(e: Entry, n: Note, c: Comment) {
    this.journal.removeComment(n, c);
    this.commit(e, n);
  }

  // ---------- topics ----------
  addTopic(name: string, pos: number) {
    const known = this.journal.topics().find((n) => norm(n) === norm(name)) || clean(name);
    if (!known) return;
    if (!has(this.data, known)) this.data.tags.push({ name: known, pos });
    this.save();
  }
  removeTopic(name: string) {
    this.data.tags = this.data.tags.filter((t) => t.name !== name);
    this.save();
  }
  renameTopic(name: string, value: string, other?: string) {
    for (const e of this.entries) {
      if (other && has(e, other)) e.tags = e.tags.filter((t) => t.name !== name);
      for (const t of e.tags) if (t.name === name) t.name = other || value;
    }
    for (const list of [this.journal.defaults, this.excluded, this.selection])
      for (let i = 0; i < list.length; i++) if (list[i] === name) list[i] = other || value;
    this.journal.renameTopic(name, value, other);
    this.journal.sync();
    this.draw();
  }

  // ---------- collections & exclusions ----------
  collectItem(c: Collection, e: Entry, n?: Note) {
    if (n) n.id ??= this.store.newId();
    if (!c.items.some((i) => i.entry === e.id && i.note === n?.id))
      c.items.push({ entry: e.id, note: n?.id });
    this.close();
    if (n) this.commit(e, n);
    else {
      this.journal.sync();
      this.draw();
    }
  }
  findOrCreateCollection(raw: string): Collection | null {
    const name = clean(raw);
    if (!name) return null;
    let c = this.journal.collections.find((x) => norm(x.name) === norm(name));
    if (!c) {
      c = { name, items: [] };
      this.journal.collections.push(c);
    }
    return c;
  }
  moveCollectionItem(c: Collection, i: number, j?: number) {
    const [item] = c.items.splice(i, 1);
    if (j != null && item) c.items.splice(j, 0, item);
    this.journal.sync();
    this.draw();
  }
  toggleExcluded(name: string) {
    this.excluded = this.excluded.includes(name)
      ? this.excluded.filter((x) => x !== name)
      : [...this.excluded, name];
    this.feed();
  }
  setDefaults(list: string[]) {
    this.journal.defaults = [...list];
    this.journal.sync();
    this.draw();
  }

  // ---------- the entry ----------
  change(values: Partial<Entry>, e = this.data) {
    Object.assign(e, values);
    this.save();
    this.draw();
  }
  removeEntry(e: Entry) {
    this.journal.remove(e);
    if (this.writing === e) this.writing = this.journal.blank();
    if (this.data === e) {
      this.data = this.writing;
      this.feed();
    } else this.draw();
  }
  private syncLeadPhoto(e: Entry) {
    const first = e.photos[0];
    e.photoId = first?.id ?? null;
    e.photo = first?.url ?? null;
    e.photoLayout = first?.layout ?? null;
  }
  updatePhotoLayout(e: Entry, photoId: string, layout: PhotoLayout) {
    const item = e.photos.find((p) => p.id === photoId);
    if (item) item.layout = layout;
    if (e.photos[0]?.id === photoId || !item) e.photoLayout = layout;
    this.save();
    this.draw();
  }
  removePhoto(e: Entry, photoId = e.photoId) {
    if (photoId) {
      if (photoId.startsWith("queued:")) void removeQueuedPhoto(photoId);
      else void this.store.remove("attachment", photoId, { confirm: true });
      e.photos = e.photos.filter((p) => p.id !== photoId);
    } else {
      e.photos = [];
    }
    this.syncLeadPhoto(e);
    this.save();
    this.draw();
  }
  private async hydrateQueuedPhotos() {
    const queued = await listQueuedPhotos();
    if (!queued.length) return;
    let changed = false;
    for (const item of queued) {
      const e = this.entries.find((x) => x.id === item.entryId);
      if (!e) continue;
      if (!e.photos.some((p) => p.id === item.id)) {
        e.photos.push({ id: item.id, url: URL.createObjectURL(item.blob), layout: null });
        this.syncLeadPhoto(e);
        changed = true;
      }
    }
    if (changed) this.draw();
    if (this.store.status().state !== "offline") void this.flushPhotoQueue();
  }
  async flushPhotoQueue() {
    if (this.flushingPhotos || this.store.status().state === "offline") return;
    this.flushingPhotos = true;
    try {
      const queued = await listQueuedPhotos();
      for (const item of queued) {
        const e = this.entries.find((x) => x.id === item.entryId);
        if (!e) {
          await removeQueuedPhoto(item.id);
          continue;
        }
        if (this.store.get("entry", e.id)?.pending) continue;
        try {
          const uploaded = await this.store.uploadPhoto(item.blob, {
            entryId: e.id,
            width: item.width,
            height: item.height,
          });
          const existing = e.photos.find((p) => p.id === item.id);
          if (existing) {
            if (existing.url.startsWith("blob:")) URL.revokeObjectURL(existing.url);
            existing.id = uploaded.id;
            existing.url = this.store.photoUrl(uploaded.id);
          } else {
            e.photos.push({ id: uploaded.id, url: this.store.photoUrl(uploaded.id), layout: null });
          }
          await removeQueuedPhoto(item.id);
          this.syncLeadPhoto(e);
          this.photoState.set(e, "");
          this.save();
          this.draw();
        } catch {
          break;
        }
      }
    } finally {
      this.flushingPhotos = false;
    }
  }
  async attachPhotos(e: Entry, files: File[]) {
    if (!files.length || this.photoState.get(e)?.startsWith("Loading photo")) return;
    const say = (message: string) => {
      this.photoState.set(e, message);
      this.draw();
    };
    try {
      const { store } = this;
      if (!this.entries.includes(e)) {
        this.entries.unshift(e);
        e.time = timeNow();
        e.date = today();
      }
      this.save();
      const offline =
        store.status().state === "offline" ||
        (typeof navigator !== "undefined" && !navigator.onLine);
      if (!offline && store.get("entry", e.id)?.pending) await this.stored(e);
      let queuedAny = false;
      for (let i = 0; i < files.length; i++) {
        say(files.length > 1 ? `Loading photo ${i + 1} of ${files.length}…` : "Loading photo…");
        const canvas = await shrink(files[i]!);
        const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.85));
        if (!blob) throw new Error("Failed to encode photo");
        const { width, height } = canvas;
        const layout: Partial<PhotoLayout> | null =
          e.photos.length > 0
            ? { placement: "attached", size: "medium", crop: false, anchor: 0 }
            : null;
        try {
          if (offline) throw new Error("offline");
          const photo = await store.uploadPhoto(blob, { entryId: e.id, width, height });
          e.photos.push({ id: photo.id, url: store.photoUrl(photo.id), layout });
        } catch {
          const qid = `queued:${store.newId()}`;
          const saved = await enqueuePhoto({
            id: qid,
            entryId: e.id,
            blob,
            width,
            height,
            createdAt: Date.now(),
          });
          if (!saved) throw new Error("offline");
          e.photos.push({ id: qid, url: URL.createObjectURL(blob), layout });
          queuedAny = true;
        }
        this.syncLeadPhoto(e);
        this.save();
      }
      say(queuedAny ? "Photo queued — will upload when online." : "");
    } catch {
      say("Photo not uploaded. Check your connection and try a JPEG or PNG.");
    }
  }
  /** Resolves when the server holds the entry: a photograph cannot arrive before it. */
  private stored(e: Entry) {
    return new Promise<void>((ok, fail) => {
      const stop = this.store.on("status", (s) => {
        const row = this.store.get("entry", e.id);
        if (row?.pending && s.state === "saving") return;
        stop();
        if (!row || row.pending || row.held) fail(new Error("Entry not saved"));
        else ok();
      });
    });
  }

  // ---------- the dialog ----------
  frame(title: string, body: ReactNode, className = "") {
    const y = document.activeElement?.getBoundingClientRect().top || 100;
    const { dialog } = this;
    if (!dialog) return;
    // Opened before its content is drawn, so that the content may take the focus.
    if (!dialog.open) dialog.showModal();
    this.panel = { title, body, className, serial: ++this.serial };
    this.draw();
    dialog.style.top = Math.max(12, Math.min(y, innerHeight * 0.18)) + "px";
    dialog.scrollTop = 0;
  }
  close() {
    this.dialog?.close();
  }
  closed() {
    if (this.dialog?.open) return; // another panel has opened meanwhile
    this.panel = null;
    this.draw();
    if (!this.active && this.surface.collapsed) this.preview(null);
    this.catchUp();
  }
}

/** A photograph small enough to keep, on white. Reads whatever the browser can open. */
async function shrink(file: File) {
  const url = URL.createObjectURL(file);
  let image: HTMLImageElement | ImageBitmap | undefined;
  try {
    image = await new Promise<HTMLImageElement>((ok, fail) => {
      const img = new Image();
      img.onload = () => ok(img);
      img.onerror = fail;
      img.src = url;
    }).catch(() => createImageBitmap(file));
    const scale = Math.min(1, 1200 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const c = canvas.getContext("2d")!;
    c.fillStyle = "white";
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    if (image && "close" in image) image.close();
    URL.revokeObjectURL(url);
  }
}

let current: Promise<Diary> | undefined;
/** The one diary of this page, opened once. */
export const openDiary = () =>
  (current ??= openJournal().then((store) => new Diary(store, new Journal(store))));

/** Draws the component again whenever the diary changes. */
export function useDiary(diary: Diary) {
  useSyncExternalStore(diary.subscribe, diary.getVersion, diary.getVersion);
  return diary;
}
const never = () => null;
/** The passage lit up under the pointer. */
export const useLit = (diary: Diary) =>
  useSyncExternalStore(diary.subscribe, () => diary.lit, never);
/** What the store says about saving. */
export const useNotice = (diary: Diary) =>
  useSyncExternalStore(
    diary.subscribe,
    () => diary.notice,
    () => diary.notice,
  );
