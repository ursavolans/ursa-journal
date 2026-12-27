// The diary as the screens hold it: entries with their topics, marks, comments and links inside.
// Carried over from journal-sync.js. The editor changes these objects and calls sync(), which
// sends only what differs from the last known state, so an unrelated edit never deletes a detached
// passage or an unused topic.
import { makeAnchor } from "~/lib/anchors";
import type { RecordType } from "~/server/records";
import { ids, localNow, type JournalStore } from "./journal-store";

/** Changes are sent so that a record always comes after those it refers to. */
const ORDER: RecordType[] = [
  "entry",
  "topic",
  "collection",
  "setting",
  "attachment",
  "entryTopic",
  "fragment",
  "comment",
  "link",
  "collectionItem",
  "conflict",
];
type Fields = Record<string, any>;
export type Comment = { id?: string; text: string; date: string; writtenAt?: string; tz?: string };
/** A marked passage. */
export type Note = {
  id?: string;
  start: number;
  end: number;
  sign?: string | null;
  /** Further signs of the same passage: kept, not shown. */
  extra?: string[];
  under?: boolean;
  color?: string | null;
  bold?: boolean;
  italic?: boolean;
  blockquote?: boolean;
  url?: string | null;
  comments?: Comment[];
  links?: string[];
  /** Links made with "Continue writing". */
  continued?: string[];
};
export type PhotoLayout = {
  placement: "inline" | "above" | "attached";
  size: "small" | "medium" | "full";
  crop: boolean;
  anchor: number;
};
export type PhotoItem = {
  id: string;
  url: string;
  layout?: Partial<PhotoLayout> | null;
};
export type DetachedNote = {
  id: string;
  quote: string;
  sign?: string | null;
  extra?: string[];
  comments: Comment[];
  links: string[];
};
export type Entry = {
  id: string;
  text: string;
  date: string;
  time?: string;
  writtenAt?: string;
  tz?: string;
  title?: string | null;
  dream?: boolean;
  kind?: string | null;
  keep?: boolean;
  practice?: string | null;
  doc?: Fields | null;
  meta?: Fields | null;
  photoLayout?: Partial<PhotoLayout> | null;
  tags: { name: string; pos: number }[];
  notes: Note[];
  detached?: DetachedNote[];
  photos: PhotoItem[];
  photo?: string | null;
  photoId?: string | null;
};
export type Collection = { id?: string; name: string; items: { entry: string; note?: string }[] };
export type Practice = { id: string; name: string; prompts: string[] };

export const dreamKey = "\0dream";
export const practiceKey = (id: string) => "\0practice:" + id;
export const clean = (s: string) => s.trim().replace(/\s+/g, " ");
export const norm = (s: string) => clean(s).toLowerCase();
export const has = (e: Entry, topic: string) => e.tags.some((t) => t.name === topic);
export const quote = (e: Entry, n: Note) => e.text.slice(n.start, n.end);
export const today = () => new Date().toLocaleDateString("sv-SE");
export const timeNow = () => new Date().toTimeString().slice(0, 5);

const byKey = (a: Fields, b: Fields) => a.sortKey.localeCompare(b.sortKey);
const order = (i: number) => String(i).padStart(10, "0");

export class Journal {
  entries: Entry[] = [];
  collections: Collection[] = [];
  practices: Practice[] = [];
  /** Topics and practices left out of the feed by default. */
  defaults: string[] = [];
  private snapshot = new Map<string, { type: RecordType; id: string; fields: Fields | null }>();
  private topicIds = new Map<string, string>();

  constructor(private store: JournalStore) {
    this.read();
  }

  blank(date = today()): Entry {
    return { id: this.store.newId(), text: "", date, notes: [], tags: [], photos: [] };
  }
  topics(rows = this.entries) {
    return [...new Set(rows.flatMap((e) => e.tags.map((t) => t.name)))].sort((a, b) =>
      a.localeCompare(b, "ru"),
    );
  }
  collected(n: Note) {
    return !!n.id && this.collections.some((c) => c.items.some((i) => i.note === n.id));
  }
  neighbors(e: Entry) {
    return this.entries.filter(
      (x) =>
        x !== e &&
        (x.notes.some((n) => n.links?.includes(e.id)) ||
          e.notes.some((n) => n.links?.includes(x.id))),
    );
  }
  /** The entries in groups joined by links; inside a group each follows one it is linked to. */
  chains(rows: Entry[]): Entry[][] {
    const left = new Set(rows);
    const groups: Entry[][] = [];
    for (const start of rows) {
      if (!left.delete(start)) continue;
      const group = [start];
      for (const e of group) for (const x of this.neighbors(e)) if (left.delete(x)) group.push(x);
      groups.push(group);
    }
    return groups;
  }
  renameTopic(name: string, value: string, other?: string) {
    const from = this.topicIds.get(norm(name));
    this.topicIds.delete(norm(name));
    if (!other) {
      if (from) this.topicIds.set(norm(value), from);
      return;
    }
    const into = this.topicIds.get(norm(other));
    if (from && into) void this.store.mergeTopic(from, into);
    // The merge already transfers membership on the server.
    const next = this.project();
    for (const [k, r] of this.snapshot)
      if (r.type === "entryTopic" && r.fields?.topicId === from) this.snapshot.delete(k);
    for (const [k, r] of next)
      if (r.type === "entryTopic" && r.fields?.topicId === into) this.snapshot.set(k, r);
  }

  /** Takes over what the store holds. Entries keep their identity, so open views stay on them. */
  read() {
    const { store } = this;
    const previous = new Map(this.entries.map((e) => [e.id, e]));
    const rows = new Map<string, Entry>();
    const notes = new Map<string, Note>();
    const lists = new Map<string, Collection>();
    const topics = new Map(store.all("topic").map((t) => [t.id, t.name as string]));
    this.topicIds = new Map([...topics].map(([id, name]) => [norm(name), id]));
    for (const r of store.all("entry").sort((a, b) => b.writtenAt.localeCompare(a.writtenAt))) {
      const e = previous.get(r.id) || ({} as Entry);
      Object.assign(e, {
        id: r.id,
        text: r.text,
        date: r.localDate,
        time: r.localTime,
        writtenAt: r.writtenAt,
        tz: r.tz,
        title: r.title,
        dream: r.kind === "dream",
        kind: r.kind,
        keep: r.meta?.keep,
        practice: typeof r.meta?.practice === "string" ? r.meta.practice : null,
        doc: r.doc,
        meta: r.meta,
        photoLayout: r.meta?.photoLayout,
        tags: [],
        notes: [],
        detached: [],
        photos: [],
        photo: null,
        photoId: null,
      });
      rows.set(e.id, e);
    }
    for (const t of store.all("entryTopic"))
      if (topics.has(t.topicId))
        rows.get(t.entryId)?.tags.push({ name: topics.get(t.topicId)!, pos: t.pos });
    const detachedNotes = new Map<string, DetachedNote>();
    for (const f of store.all("fragment")) {
      const e = rows.get(f.entryId);
      if (!e) continue;
      if (f.detached) {
        const d: DetachedNote = {
          id: f.id,
          quote: f.quote || "",
          sign: f.signs?.[0],
          extra: f.signs?.slice(1),
          comments: [],
          links: [],
        };
        detachedNotes.set(f.id, d);
        e.detached!.push(d);
        continue;
      }
      if (f.end > e.text.length || f.start >= f.end) continue;
      const format = e.doc?.ursa?.[f.id];
      const n: Note = {
        id: f.id,
        start: f.start,
        end: f.end,
        sign: f.signs[0],
        extra: f.signs.slice(1),
        under: f.underline,
        color: f.color,
        bold: format?.bold,
        italic: format?.italic,
        blockquote: format?.blockquote,
        url: /^https?:\/\//i.test(format?.url) ? format.url : null,
        comments: [],
        links: [],
        continued: [],
      };
      e.notes.push(n);
      notes.set(f.id, n);
    }
    for (const c of store.all("comment").sort((a, b) => a.writtenAt.localeCompare(b.writtenAt))) {
      const item: Comment = {
        id: c.id,
        text: c.text,
        writtenAt: c.writtenAt,
        tz: c.tz,
        date: new Date(c.writtenAt).toLocaleDateString("sv-SE", { timeZone: c.tz }),
      };
      notes.get(c.fragmentId)?.comments!.push(item);
      detachedNotes.get(c.fragmentId)?.comments.push(item);
    }
    for (const l of store.all("link")) {
      const n = notes.get(l.fragmentId);
      n?.links!.push(l.targetEntryId);
      if (l.continuation) n?.continued!.push(l.targetEntryId);
      detachedNotes.get(l.fragmentId)?.links.push(l.targetEntryId);
    }
    for (const e of rows.values())
      e.detached = e.detached!.filter(
        (d) => d.comments.length || d.links.length || d.sign || d.quote,
      );
    for (const a of store
      .all("attachment")
      .sort((x, y) => (x.createdAt || "").localeCompare(y.createdAt || ""))) {
      const e = rows.get(a.entryId);
      if (!e) continue;
      const layouts = e.meta?.photoLayouts as Record<string, Partial<PhotoLayout>> | undefined;
      const layout = layouts?.[a.id] ?? (e.photos.length === 0 ? e.meta?.photoLayout : null);
      e.photos.push({ id: a.id, url: store.photoUrl(a.id), layout: layout ?? null });
      if (e.photos.length === 1) {
        e.photoId = a.id;
        e.photo = store.photoUrl(a.id);
        e.photoLayout = layout ?? null;
      }
    }
    for (const c of store.all("collection").sort(byKey)) {
      const list = this.collections.find((x) => x.id === c.id) || ({} as Collection);
      lists.set(c.id, Object.assign(list, { id: c.id, name: c.name, items: [] }));
    }
    for (const i of store.all("collectionItem").sort(byKey))
      lists.get(i.collectionId)?.items.push({ entry: i.entryId, note: i.fragmentId || undefined });
    this.entries = [...rows.values()];
    this.collections = [...lists.values()];
    const defaults = store.get("setting", "default-filter")?.value;
    this.defaults = Array.isArray(defaults)
      ? defaults.map((n) => (n === "@dream" ? dreamKey : n))
      : [];
    const practices = store.get("setting", "practices")?.value;
    this.practices = Array.isArray(practices)
      ? practices.filter(
          (p): p is Practice =>
            !!p &&
            typeof p.id === "string" &&
            typeof p.name === "string" &&
            Array.isArray(p.prompts),
        )
      : [];
    this.snapshot = this.project();
  }

  /** The records that represent this view. Gives ids and times to what does not have them yet. */
  private project() {
    const out: typeof this.snapshot = new Map();
    const add = (type: RecordType, id: string, fields: Fields) =>
      out.set(`${type}:${id}`, { type, id, fields });
    const newId = () => this.store.newId();
    for (const e of this.entries) {
      if (!e.writtenAt) {
        const now = localNow();
        e.writtenAt = now.writtenAt;
        e.tz = now.tz;
      }
      const formats: Fields = {};
      for (const n of e.notes) {
        n.id ??= newId();
        if (n.bold || n.italic || n.blockquote || n.url)
          formats[n.id] = {
            bold: !!n.bold,
            italic: !!n.italic,
            url: n.url || null,
            ...(n.blockquote ? { blockquote: true } : {}),
          };
      }
      const extraLayouts: Record<string, Partial<PhotoLayout>> = {};
      for (const p of (e.photos || []).slice(1)) if (p.layout) extraLayouts[p.id] = p.layout;
      const nextMeta: Fields = {
        ...e.meta,
        keep: !!e.keep,
        photoLayout: e.photos?.[0]?.layout ?? e.photoLayout ?? null,
      };
      if (e.practice) nextMeta.practice = e.practice;
      else delete nextMeta.practice;
      if (Object.keys(extraLayouts).length) nextMeta.photoLayouts = extraLayouts;
      else delete nextMeta.photoLayouts;
      add("entry", e.id, {
        writtenAt: e.writtenAt,
        tz: e.tz,
        localDate: e.date,
        localTime: e.time || "00:00",
        kind: e.dream ? "dream" : e.kind === "dream" ? null : (e.kind ?? null),
        title: e.title || null,
        text: e.text,
        meta: nextMeta,
        doc: { ...e.doc, ursa: formats },
      });
      for (const t of e.tags) {
        const key = norm(t.name);
        if (!this.topicIds.has(key)) this.topicIds.set(key, newId());
        const topicId = this.topicIds.get(key)!;
        add("topic", topicId, { name: t.name });
        add("entryTopic", ids.entryTopic(e.id, topicId), { entryId: e.id, topicId, pos: t.pos });
      }
      for (const n of e.notes) {
        const fragmentId = n.id!;
        add("fragment", fragmentId, {
          entryId: e.id,
          ...makeAnchor(e.text, n.start, n.end),
          signs: [...new Set([n.sign, ...(n.extra || [])].filter(Boolean))],
          color: n.color || null,
          underline: !!n.under,
          detached: false,
        });
        for (const c of n.comments || []) {
          c.id ??= newId();
          if (!c.writtenAt) {
            const now = localNow();
            c.writtenAt = now.writtenAt;
            c.tz = now.tz;
          }
          add("comment", c.id, { fragmentId, writtenAt: c.writtenAt, tz: c.tz, text: c.text });
        }
        for (const id of n.links || [])
          add("link", ids.link(fragmentId, id), {
            fragmentId,
            sourceEntryId: e.id,
            targetEntryId: id,
            continuation: !!n.continued?.includes(id),
          });
      }
    }
    this.collections.forEach((c, i) => {
      const collectionId = (c.id ??= newId());
      add("collection", collectionId, { name: c.name, sortKey: order(i) });
      c.items.forEach((item, j) =>
        add("collectionItem", ids.collectionItem(collectionId, item.entry, item.note), {
          collectionId,
          entryId: item.entry,
          fragmentId: item.note || null,
          sortKey: order(j),
        }),
      );
    });
    add("setting", "default-filter", {
      value: this.defaults.map((n) => (n === dreamKey ? "@dream" : n)),
    });
    if (this.practices.length || this.store.get("setting", "practices"))
      add("setting", "practices", { value: this.practices });
    return out;
  }

  /** Sends what changed since the last call, as one change or as one atomic group. */
  sync() {
    const next = this.project();
    const ops: { type: RecordType; id: string; fields: Fields | null }[] = [];
    for (const [k, r] of next)
      if (JSON.stringify(this.snapshot.get(k)?.fields) !== JSON.stringify(r.fields)) ops.push(r);
    for (const [k, r] of this.snapshot)
      if (!next.has(k)) {
        if (r.type === "fragment") ops.push({ ...r, fields: { detached: true } });
        if (r.type === "entryTopic" || r.type === "collectionItem")
          ops.push({ ...r, fields: null });
      }
    this.snapshot = next;
    if (!ops.length) return;
    ops.sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));
    const [only] = ops;
    if (ops.length === 1 && only) {
      if (only.fields) void this.store.put(only.type, only.id, only.fields);
      else void this.store.remove(only.type, only.id);
      return;
    }
    void this.store.atomic((tx) => {
      for (const r of ops)
        if (r.fields) tx.put(r.type, r.id, r.fields);
        else tx.remove(r.type, r.id);
    });
  }

  /** Explicitly soft-deletes a single comment without touching comments of detached fragments. */
  removeComment(n: Note, c: Comment) {
    if (!n.comments) return;
    n.comments = n.comments.filter((x) => x !== c);
    if (c.id) {
      this.snapshot.delete(`comment:${c.id}`);
      void this.store.remove("comment", c.id);
    }
  }

  /** Deletes an entry with everything that belongs to it, and the links that led to it. */
  remove(e: Entry) {
    this.entries = this.entries.filter((x) => x !== e);
    for (const c of this.collections) c.items = c.items.filter((item) => item.entry !== e.id);
    for (const other of this.entries)
      for (const n of other.notes) {
        n.links = n.links?.filter((id) => id !== e.id);
        n.continued = n.continued?.filter((id) => id !== e.id);
      }
    this.snapshot = this.project();
    void this.store.remove("entry", e.id, { confirm: true });
  }
}
