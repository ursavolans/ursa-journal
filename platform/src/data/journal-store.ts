// Storage adapter for the journal UI, carried over from server/public/journal-store.js with the same
// storage keys and format, so a device keeps its cache and unsent changes across the switch.
// Contract: docs/tech-spec.md. The UI never talks to the API directly.
//
// - Every change is queued locally first (outbox in localStorage), then sent with a mutation id,
//   so a retry after a dropped connection is answered from the server's record, never duplicated.
// - "saved" is reported only after the server confirmed every queued change.
// - Changes from other devices arrive through /api/events and /api/changes (missed ones too).
// - A conflicting edit is never dropped: the local version stays visible and held until resolved.
import type { Mutation, RecordType, Result } from "~/server/records";
import { LocalStore } from "./local-store";

/** A record as a view reads it: server fields, the fields of its type, and local marks. */
export type JournalRecord = {
  type: RecordType;
  id: string;
  version: number;
  seq: number;
  deletedAt?: string | true | null;
  /** Not confirmed by the server yet. */
  pending?: true;
  /** Shows this device's version of a conflict. */
  held?: true;
  // The fields differ by type; the server checks them (shapes in src/server/records.ts).
  [field: string]: any;
};
export type Data = { [field: string]: any };
type Queued = Omit<Mutation, "mid" | "data"> & {
  mid: string;
  data?: Data;
  /** Waits for the version that an earlier queued change of the same record produces. */
  chained?: boolean;
  group?: string;
  sent?: boolean;
};
type NewChange = Omit<Queued, "mid">;
/** Server answers, plus "held" for a change added to an unresolved conflict. */
export type SaveResult = {
  status: Result["status"] | "held";
  detail?: unknown;
  record?: JournalRecord;
  changed?: JournalRecord[];
  server?: JournalRecord | null;
  conflict?: JournalRecord;
};
/** Stands in a change announcement for a record that is no longer there. */
type Gone = { type: RecordType; id: string; deletedAt: true };
export type Held = {
  type: RecordType;
  id: string;
  mine: Data & { deleted?: true };
  server?: JournalRecord | null;
  conflict?: JournalRecord;
};
export type Status = {
  state: "saving" | "saved" | "offline" | "conflict";
  label: string;
  pending: number;
  conflicts: number;
  /** false: unsent text would not survive a reload, so warn and offer Copy. */
  localSaving: boolean;
  lastSavedAt: string | null;
  space: string | null;
};
type Failure = { mutation: Queued; result: SaveResult };
export type StoreEvents = {
  change: { records: (JournalRecord | Gone)[]; origin: "local" | "remote" };
  status: Status;
  conflict: Held;
  protected: Failure;
  exists: Failure;
  "rolled-back": Failure;
  error: Failure;
  "local-unavailable": { type: RecordType; id: string };
  "signed-out": object;
};
type Listener = (payload: any) => void;
export type StoreOptions = {
  base?: string;
  fetch?: typeof fetch;
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
  device?: string;
  flushDelay?: number;
};
export type JournalStore = Store | LocalStore;

const randomId = () => {
  if (typeof globalThis.crypto?.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 15) | 64;
  b[8] = (b[8]! & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};
export const ids = {
  entryTopic: (entryId: string, topicId: string) => `${entryId}~${topicId}`,
  link: (fragmentId: string, targetEntryId: string) => `${fragmentId}~${targetEntryId}`,
  collectionItem: (collectionId: string, entryId: string, fragmentId?: string | null) =>
    `${collectionId}~${entryId}~${fragmentId || "-"}`,
};
export const topicKey = (name: string) => name.trim().replace(/\s+/g, " ").toLocaleLowerCase("ru");
const key = (type: string, id: string) => `${type}:${id}`;

export function localNow() {
  const d = new Date();
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const p = (n: number) => String(n).padStart(2, "0");
  return {
    writtenAt: d.toISOString(),
    tz,
    localDate: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`,
    localTime: `${p(d.getHours())}:${p(d.getMinutes())}`,
  };
}

export class Store {
  readonly localOnly = false;
  private base: string;
  private fetch: typeof fetch;
  private storage: StoreOptions["storage"];
  private device: string;
  private records = new Map<string, JournalRecord>(); // server records, tombstones included
  private queue: Queued[] = []; // pending mutations, in order
  private held = new Map<string, Held>();
  private waiters = new Map<string, ((r: SaveResult) => void)[]>();
  private listeners = new Map<string, Set<Listener>>();
  private cursor = 0;
  private online = true;
  private localOk = true;
  private sending = false;
  private listening = false;
  private retryMs = 1000;
  private flushDelay: number; // keystrokes within this window go as one save
  private flushTimer?: ReturnType<typeof setTimeout>;
  private lastSavedAt: string | null = null;
  private lastSig = "";
  private seqNo = 0;
  private deviceId: string;
  space: string | null = null;
  build: string | null = null;
  lastBackup: string | null = null;
  /** Set to end the live-update loop. */
  stopped = false;

  constructor(opts: StoreOptions) {
    this.base = opts.base || "";
    this.fetch = opts.fetch || globalThis.fetch.bind(globalThis);
    this.storage = opts.storage === undefined ? globalThis.localStorage : opts.storage;
    this.device = opts.device || "";
    this.flushDelay = opts.flushDelay ?? 300;
    this.deviceId = this._load("device") || randomId().slice(0, 8);
    this._save("device", this.deviceId);
  }

  // ---------- events ----------
  on<K extends keyof StoreEvents>(name: K, fn: (payload: StoreEvents[K]) => void) {
    if (!this.listeners.has(name)) this.listeners.set(name, new Set());
    this.listeners.get(name)!.add(fn);
    return () => this.listeners.get(name)!.delete(fn);
  }
  private _emit<K extends keyof StoreEvents>(name: K, payload: StoreEvents[K]) {
    for (const fn of this.listeners.get(name) || []) {
      try {
        fn(payload);
      } catch (e) {
        console.error(e);
      }
    }
  }

  // ---------- local persistence ----------
  private _k(name: string) {
    return `ursa-journal-server:${this.space || "?"}:${name}`;
  }
  private _load(name: string): any {
    try {
      const raw = this.storage?.getItem(this._k(name));
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }
  private _save(name: string, value: unknown) {
    try {
      if (!this.storage) throw new Error("no storage");
      this.storage.setItem(this._k(name), JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }
  private _persistQueue() {
    const ok = this._save("outbox", { queue: this.queue, held: [...this.held.values()] });
    if (ok !== this.localOk) {
      this.localOk = ok;
      this._status();
    }
    return ok;
  }
  private _persistCache() {
    // Best effort: losing the cache only means downloading the journal again.
    this._save("cache", { cursor: this.cursor, records: [...this.records.values()] });
  }

  // ---------- startup ----------
  async open() {
    // A connection that hangs must not keep the diary shut on a device that already has it.
    let known: string | null | undefined;
    try {
      known = this.storage?.getItem("ursa-journal-server:last-space");
    } catch {}
    try {
      const info = await inTime(this._api("GET", "/api/info"), known ? 4000 : 30_000);
      this.space = info.space;
      this.build = info.build;
      this.lastBackup = info.lastBackup;
      this.storage?.setItem?.("ursa-journal-server:last-space", info.space);
    } catch (e) {
      if ((e as HttpError).status === 401) throw e;
      try {
        this.space = this.storage?.getItem("ursa-journal-server:last-space") || null;
      } catch {}
      this.online = false;
    }
    this.deviceId = this._load("device") || this.deviceId;
    this._save("device", this.deviceId);
    const cache = this._load("cache");
    if (cache) {
      this.cursor = cache.cursor;
      for (const r of cache.records) this.records.set(key(r.type, r.id), r);
    }
    const outbox = this._load("outbox");
    if (outbox) {
      this.queue = outbox.queue || [];
      for (const h of outbox.held || []) this.held.set(key(h.server?.type || h.type, h.id), h);
    }
    this.localOk = this._persistQueue();
    if (typeof globalThis.addEventListener === "function") {
      addEventListener("online", () => this.kick());
      addEventListener("offline", () => {
        this.online = false;
        this._status();
      });
    }
    if (globalThis.document) {
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") this.kick();
      });
    }
    if (this.online)
      await inTime(this.pull(), cache ? 4000 : 30_000).catch(() => {
        this.online = false;
      });
    this._listen();
    this._flush();
    this._status();
    return this;
  }

  // ---------- reading ----------
  /** Current view: server record overlaid with pending local changes. */
  get(type: RecordType, id: string): JournalRecord | null {
    const k = key(type, id);
    const known = this.records.get(k);
    let r: JournalRecord | null = known ? { ...known } : null;
    const h = this.held.get(k);
    if (h) r = h.mine.deleted ? null : ({ ...r, ...h.mine, type, id, held: true } as JournalRecord);
    for (const m of this.queue) {
      if (m.type !== type || m.id !== id) continue;
      if (m.op === "delete") r = null;
      else if (m.op === "put")
        r = { ...(r || { type, id, version: 0, seq: 0 }), ...m.data, pending: true };
    }
    if (r && r.deletedAt) return null;
    return r;
  }
  all(type: RecordType, filter?: (r: JournalRecord) => boolean) {
    const seen = new Set<string>();
    const out: JournalRecord[] = [];
    const consider = (id: string) => {
      if (seen.has(id)) return;
      seen.add(id);
      const r = this.get(type, id);
      if (r && (!filter || filter(r))) out.push(r);
    };
    for (const r of this.records.values()) if (r.type === type) consider(r.id);
    for (const m of this.queue) if (m.type === type) consider(m.id);
    for (const h of this.held.values()) if (h.type === type) consider(h.id);
    return out;
  }
  /** Backlinks: links whose target is this entry. */
  backlinks(entryId: string) {
    return this.all("link", (l) => l.targetEntryId === entryId);
  }
  conflicts() {
    return [...this.held.values()];
  }

  // ---------- writing ----------
  newId() {
    return randomId();
  }
  private _mid() {
    return `${this.deviceId}.${Date.now().toString(36)}.${(this.seqNo++).toString(36)}`;
  }
  private _baseFor(type: RecordType, id: string): { chained: boolean; base: number | null } {
    // The version the server will have once earlier queued mutations for this record apply.
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const m = this.queue[i]!;
      if (m.type === type && m.id === id) return { chained: true, base: null };
    }
    const r = this.records.get(key(type, id));
    return { chained: false, base: r ? r.version : null };
  }
  private _enqueue(change: NewChange, group?: string): Promise<SaveResult> {
    const m = change as Queued; // gets its mid below, when it is queued
    const k = key(m.type, m.id);
    if (this.held.has(k) && m.op !== "resolve") {
      // A conflicted record: keep the newest local version with the held copy until resolved.
      const h = this.held.get(k)!;
      h.mine = m.op === "delete" ? { deleted: true } : { ...h.mine, ...m.data };
      this._persistQueue();
      this._emit("change", {
        records: [this.get(m.type, m.id) || { type: m.type, id: m.id, deletedAt: true }],
        origin: "local",
      });
      return Promise.resolve({ status: "held" });
    }
    // Coalesce with a not-yet-sent put for the same record.
    const last =
      this.queue.findLast?.((x) => x.type === m.type && x.id === m.id) ??
      [...this.queue].reverse().find((x) => x.type === m.type && x.id === m.id);
    if (
      m.op === "put" &&
      last &&
      last.op === "put" &&
      !last.sent &&
      (last.group || null) === (group || null)
    ) {
      Object.assign(last.data!, m.data);
      this._persistQueue();
      this._emit("change", { records: [this.get(m.type, m.id)!], origin: "local" });
      this._status();
      this._later();
      return new Promise((res) => this._wait(last.mid, res));
    }
    const { chained, base } = this._baseFor(m.type, m.id);
    Object.assign(m, { mid: this._mid(), base, chained, device: this.device || undefined, group });
    this.queue.push(m);
    const persisted = this._persistQueue();
    this._emit("change", {
      records: [this.get(m.type, m.id) || { type: m.type, id: m.id, deletedAt: true }],
      origin: "local",
    });
    this._status();
    if (!persisted) this._emit("local-unavailable", { type: m.type, id: m.id });
    this._later();
    return new Promise((res) => this._wait(m.mid, res));
  }
  private _wait(mid: string, res: (r: SaveResult) => void) {
    if (!this.waiters.has(mid)) this.waiters.set(mid, []);
    this.waiters.get(mid)!.push(res);
  }

  /** Create or change a record. `data` holds only the fields that change for an existing record. */
  put(type: RecordType, id: string, data: Data) {
    const current = this.get(type, id);
    const full = { ...(current ? strip(current) : {}), ...data };
    return this._enqueue({ op: "put", type, id, data: full });
  }
  /** Delete. Resolves {status:"protected", detail} when comments or links would go with it. */
  remove(type: RecordType, id: string, { confirm = false } = {}) {
    return this._enqueue({ op: "delete", type, id, confirm });
  }
  mergeTopic(fromId: string, intoId: string) {
    return this._enqueue({ op: "merge", type: "topic", id: fromId, into: intoId, confirm: true });
  }
  /** Several changes applied together or not at all (e.g. new text plus moved fragments). */
  atomic(
    fn: (batch: {
      put: (type: RecordType, id: string, data: Data) => void;
      remove: (type: RecordType, id: string, o?: { confirm?: boolean }) => void;
    }) => void,
  ): Promise<SaveResult[]> {
    const ops: NewChange[] = [];
    fn({
      put: (type, id, data) => void ops.push({ op: "put", type, id, data }),
      remove: (type, id, o = {}) => void ops.push({ op: "delete", type, id, confirm: !!o.confirm }),
    });
    // Typing before a marked passage produces one such group per keystroke: fold it into the
    // previous group while that one has not been sent yet.
    const last = this.queue[this.queue.length - 1];
    const prev = last?.group ? this.queue.filter((m) => m.group === last.group) : null;
    if (
      last &&
      prev &&
      prev.every((m) => !m.sent && m.op === "put") &&
      ops.every((o) => o.op === "put") &&
      !ops.some((o) => this.held.has(key(o.type, o.id)))
    ) {
      for (const o of ops) {
        const twin = prev.find((m) => m.type === o.type && m.id === o.id);
        if (twin) Object.assign(twin.data!, o.data);
        else {
          const current = this.get(o.type, o.id);
          const { chained, base } = this._baseFor(o.type, o.id);
          this.queue.push({
            ...o,
            data: { ...(current ? strip(current) : {}), ...o.data },
            mid: this._mid(),
            base,
            chained,
            device: this.device || undefined,
            group: last.group,
          });
        }
      }
      this._persistQueue();
      this._emit("change", {
        records: ops.map((o) => this.get(o.type, o.id)).filter((r) => r !== null),
        origin: "local",
      });
      this._status();
      this._later();
      return Promise.all(
        this.queue
          .filter((m) => m.group === last.group)
          .map((m) => new Promise<SaveResult>((res) => this._wait(m.mid, res))),
      );
    }
    const group = this._mid();
    return Promise.all(
      ops.map((o) => {
        if (o.op === "delete")
          return this._enqueue({ op: "delete", type: o.type, id: o.id, confirm: o.confirm }, group);
        const current = this.get(o.type, o.id);
        return this._enqueue(
          {
            op: "put",
            type: o.type,
            id: o.id,
            data: { ...(current ? strip(current) : {}), ...o.data },
          },
          group,
        );
      }),
    );
  }

  /** New entry from the first words: date, time and time zone of this device. */
  createEntry(text: string, extra: Data = {}) {
    const id = this.newId();
    const p = this.put("entry", id, {
      ...localNow(),
      kind: null,
      title: null,
      doc: null,
      meta: null,
      text,
      ...extra,
    });
    return { id, saved: p };
  }

  /** Keep mine / take theirs / save a merged version. Resolves the server conflict record too. */
  async resolveConflict(type: RecordType, id: string, choice: "mine" | "theirs" | Data) {
    const k = key(type, id);
    const h = this.held.get(k);
    if (!h) return;
    this.held.delete(k);
    const server = this.records.get(k);
    if (choice !== "theirs") {
      const data: Data = choice === "mine" ? h.mine : (choice as Data);
      if (data.deleted)
        this.queue.push({
          op: "delete",
          type,
          id,
          confirm: true,
          mid: this._mid(),
          base: server?.version ?? null,
        });
      else
        this.queue.push({
          op: "put",
          type,
          id,
          data: { ...strip(server || {}), ...data },
          mid: this._mid(),
          base: server?.version ?? null,
        });
    }
    if (h.conflict)
      this.queue.push({
        op: "resolve",
        type: "conflict",
        id: h.conflict.id,
        mid: this._mid(),
        base: null,
      });
    this._persistQueue();
    this._emit("change", {
      records: [this.get(type, id) || { type, id, deletedAt: true }],
      origin: "local",
    });
    this._status();
    this._flush();
  }

  // ---------- photos ----------
  /** Uploads a photo now (needs the network). Resolves the attachment record. */
  async uploadPhoto(
    blob: Blob,
    {
      entryId = null,
      width = null,
      height = null,
    }: { entryId?: string | null; width?: number | null; height?: number | null } = {},
  ): Promise<JournalRecord> {
    const id = this.newId();
    const headers: Record<string, string> = {
      "Content-Type": blob.type || "image/jpeg",
      "X-Journal-Client": "1",
    };
    if (entryId) headers["X-Entry-Id"] = entryId;
    if (width) headers["X-Width"] = String(width);
    if (height) headers["X-Height"] = String(height);
    const res = await this.fetch(`${this.base}/api/attachments/${id}/content`, {
      method: "PUT",
      headers,
      body: blob,
      credentials: "same-origin",
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok)
      throw Object.assign(new Error(body.error || `upload failed ${res.status}`), {
        status: res.status,
      });
    this._apply([body.record], "local");
    return body.record;
  }
  photoUrl(id: string) {
    return `${this.base}/api/attachments/${id}/content`;
  }

  // ---------- network ----------
  private async _api(method: string, path: string, body?: unknown): Promise<any> {
    const res = await this.fetch(`${this.base}${path}`, {
      method,
      credentials: "same-origin",
      headers: body
        ? { "Content-Type": "application/json", "X-Journal-Client": "1" }
        : { "X-Journal-Client": "1" },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401) {
      this._emit("signed-out", {});
      throw Object.assign(new Error("signed out"), { status: 401 });
    }
    const json = await res.json().catch(() => null);
    if (!res.ok)
      throw Object.assign(new Error(json?.error || `HTTP ${res.status}`), {
        status: res.status,
        body: json,
      });
    return json;
  }

  /** Fetch everything after our cursor (also used after a reconnect). */
  async pull() {
    for (;;) {
      const page = await this._api("GET", `/api/changes?since=${this.cursor}`);
      this.online = true;
      this._apply(page.records, "remote");
      this.cursor = Math.max(this.cursor, page.cursor);
      if (!page.more) break;
    }
    this._persistCache();
    this._status();
  }

  private _apply(records: (JournalRecord | undefined)[], origin: "local" | "remote") {
    const changed: JournalRecord[] = [];
    for (const r of records) {
      if (!r) continue;
      const k = key(r.type, r.id);
      const old = this.records.get(k);
      if (old && old.seq >= r.seq) continue;
      this.records.set(k, r);
      changed.push(r);
    }
    if (changed.length)
      this._emit("change", { records: changed.map((r) => this.get(r.type, r.id) || r), origin });
  }

  private _listen() {
    if (this.listening) return;
    this.listening = true;
    const loop = async () => {
      for (;;) {
        try {
          const res = await this.fetch(`${this.base}/api/events`, {
            credentials: "same-origin",
            headers: { Accept: "text/event-stream" },
          });
          if (res.status === 401) {
            this._emit("signed-out", {});
            return;
          }
          if (!res.ok || !res.body) throw new Error("events");
          this.online = true;
          await this.pull().catch(() => {});
          this._flush();
          const reader = res.body.getReader();
          const dec = new TextDecoder();
          let buf = "";
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += dec.decode(value, { stream: true });
            let i;
            while ((i = buf.indexOf("\n\n")) !== -1) {
              const chunk = buf.slice(0, i);
              buf = buf.slice(i + 2);
              const data = chunk.split("\n").find((l) => l.startsWith("data:"));
              if (!data) continue;
              const { head } = JSON.parse(data.slice(5));
              if (head > this.cursor) await this.pull().catch(() => {});
            }
          }
        } catch {
          this.online = false;
          this._status();
        }
        if (this.stopped) return;
        await sleep(3000);
        // Polling safety net in case the event stream is blocked by a proxy or network.
        await this.pull().catch(() => {});
      }
    };
    loop();
  }

  kick() {
    this.retryMs = 1000;
    this.pull().catch(() => {});
    this._flush();
  }

  private _later() {
    clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => this._flush(), this.flushDelay);
  }

  private async _flush() {
    if (this.sending || !this.queue.length) return;
    this.sending = true;
    try {
      while (this.queue.length) {
        const batch = this._nextBatch();
        for (const m of batch) m.sent = true;
        this._persistQueue();
        let out;
        try {
          out = await this._api("POST", "/api/sync", {
            atomic: batch.length > 1 && !!batch[0]!.group,
            mutations: batch.map(({ mid, type, id, op, base, data, confirm, into, device }) => ({
              mid,
              type,
              id,
              op,
              base,
              data,
              confirm,
              into,
              device,
            })),
          });
        } catch (error) {
          const e = error as HttpError;
          if (e.status === 401) break;
          if (e.status === 400) {
            // Contract error: report, drop, keep going. The text stays in the error event.
            for (const m of batch) this._finish(m, { status: "invalid", detail: e.body });
            continue;
          }
          this.online = false;
          this._status();
          setTimeout(() => this._flush(), this.retryMs);
          this.retryMs = Math.min(this.retryMs * 2, 30000);
          break;
        }
        this.online = true;
        this.retryMs = 1000;
        const results = new Map<string, SaveResult>(out.results.map((r: Result) => [r.mid, r]));
        for (const m of batch) this._finish(m, results.get(m.mid)!);
        this.lastSavedAt = new Date().toISOString();
        this._persistQueue();
        this._persistCache();
      }
    } finally {
      this.sending = false;
      this._status();
    }
  }

  private _nextBatch() {
    const first = this.queue[0]!;
    if (first.group) return this.queue.filter((m) => m.group === first.group);
    const batch: Queued[] = [];
    const keys = new Set<string>();
    for (const m of this.queue) {
      // One mutation per record per batch: the next one needs the version this one produces.
      if (m.group || batch.length >= 50 || keys.has(key(m.type, m.id))) break;
      keys.add(key(m.type, m.id));
      batch.push(m);
    }
    return batch;
  }

  private _finish(m: Queued, r: SaveResult) {
    this.queue = this.queue.filter((x) => x !== m);
    const k = key(m.type, m.id);
    if (r.record) this._apply([r.record, ...(r.changed || [])], "local");
    // Later queued edits of the same record build on the version the server now has.
    const next = this.queue.find((x) => x.type === m.type && x.id === m.id);
    if (next && next.chained) {
      next.base = this.records.get(k)?.version ?? null;
      next.chained = false;
    }
    if (r.status === "conflict") {
      const later = this.queue.filter((x) => x.type === m.type && x.id === m.id);
      this.queue = this.queue.filter((x) => !later.includes(x));
      let mine: Held["mine"] = m.op === "delete" ? { deleted: true } : { ...m.data };
      for (const x of later) mine = x.op === "delete" ? { deleted: true } : { ...mine, ...x.data };
      // Hold the local version before announcing the server's: a view that redraws on that
      // announcement must still read what was typed here.
      this.held.set(k, { type: m.type, id: m.id, mine, server: r.server, conflict: r.conflict });
      if (r.server) this._apply([r.server], "remote");
      if (r.conflict) this._apply([r.conflict], "remote");
      this._emit("conflict", this.held.get(k)!);
    }
    if (
      r.status === "protected" ||
      r.status === "exists" ||
      r.status === "invalid" ||
      r.status === "missing" ||
      r.status === "rolled-back"
    ) {
      this._emit(r.status === "invalid" || r.status === "missing" ? "error" : r.status, {
        mutation: m,
        result: r,
      });
      this._emit("change", {
        records: [this.get(m.type, m.id) || { type: m.type, id: m.id, deletedAt: true }],
        origin: "local",
      });
    }
    for (const res of this.waiters.get(m.mid) || []) res(r);
    this.waiters.delete(m.mid);
  }

  // ---------- status ----------
  status(): Status {
    let state: Status["state"] = "saved";
    if (this.queue.length) state = this.online ? "saving" : "offline";
    else if (!this.online) state = "offline";
    if (this.held.size) state = "conflict";
    return {
      state, // "saving" | "saved" | "offline" | "conflict"
      label: { saving: "Saving", saved: "Saved", offline: "Offline", conflict: "Conflict" }[state],
      pending: this.queue.length,
      conflicts: this.held.size,
      localSaving: this.localOk, // false: unsent text would not survive a reload — warn and offer Copy
      lastSavedAt: this.lastSavedAt,
      space: this.space,
    };
  }
  private _status() {
    const s = this.status();
    const sig = JSON.stringify([s.state, s.pending, s.conflicts, s.localSaving]);
    if (sig === this.lastSig) return;
    this.lastSig = sig;
    this._emit("status", s);
  }

  /** Text of everything not yet confirmed by the server, for a Copy button. */
  unsavedText() {
    const parts: string[] = [];
    for (const m of this.queue) if (m.type === "entry" && m.data?.text) parts.push(m.data.text);
    for (const h of this.held.values())
      if (h.type === "entry" && h.mine?.text) parts.push(h.mine.text);
    return [...new Set(parts)].join("\n\n———\n\n");
  }

  async signOut() {
    this.stopped = true;
    await this.fetch(`${this.base}/logout`, { method: "POST", credentials: "same-origin" });
    try {
      for (const n of ["cache", "outbox"]) this.storage?.removeItem(this._k(n));
    } catch {}
  }
}

/** Stops waiting after `ms`. The work itself goes on, and its result still arrives. */
function inTime<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new Error("too slow")), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

const SERVER_FIELDS = [
  "type",
  "id",
  "version",
  "createdAt",
  "updatedAt",
  "deletedAt",
  "seq",
  "pending",
  "held",
  "uploaded",
  "nameKey",
  "mergedInto",
];
function strip(r: Data) {
  const o: Data = { ...r };
  for (const f of SERVER_FIELDS) delete o[f];
  return o;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type HttpError = Error & { status?: number; body?: unknown };

function isLocalMode() {
  if (typeof document === "undefined") return false;
  if (document.querySelector('meta[name="ursa-local"]')?.getAttribute("content") === "1")
    return true;
  return (
    typeof location !== "undefined" && new URLSearchParams(location.search).get("local") === "1"
  );
}

export const openJournal = (opts: StoreOptions = {}): Promise<JournalStore> =>
  !opts.base && isLocalMode() ? new LocalStore().open() : new Store(opts).open();
