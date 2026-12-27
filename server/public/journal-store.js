// Storage adapter for the journal UI. Classic script: defines globalThis.UrsaJournalStore.
// Contract: docs/tech-spec.md. The UI never talks to the API directly.
//
// - Every change is queued locally first (outbox in localStorage), then sent with a mutation id,
//   so a retry after a dropped connection is answered from the server's record, never duplicated.
// - "saved" is reported only after the server confirmed every queued change.
// - Changes from other devices arrive through /api/events and /api/changes (missed ones too).
// - A conflicting edit is never dropped: the local version stays visible and held until resolved.
(function () {
  "use strict";

  const ORDER = ["entry", "topic", "collection", "setting", "attachment", "entryTopic", "fragment", "comment", "link", "collectionItem", "conflict"];
  const randomId = () => {
    if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 15) | 64;
    b[8] = (b[8] & 63) | 128;
    const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  };
  const ids = {
    entryTopic: (entryId, topicId) => `${entryId}~${topicId}`,
    link: (fragmentId, targetEntryId) => `${fragmentId}~${targetEntryId}`,
    collectionItem: (collectionId, entryId, fragmentId) => `${collectionId}~${entryId}~${fragmentId || "-"}`,
  };
  const topicKey = (name) => name.trim().replace(/\s+/g, " ").toLocaleLowerCase("ru");
  const key = (type, id) => `${type}:${id}`;

  function localNow() {
    const d = new Date();
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    const p = (n) => String(n).padStart(2, "0");
    return {
      writtenAt: d.toISOString(),
      tz,
      localDate: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`,
      localTime: `${p(d.getHours())}:${p(d.getMinutes())}`,
    };
  }

  class Store {
    constructor(opts) {
      this.base = opts.base || "";
      this.fetch = opts.fetch || globalThis.fetch.bind(globalThis);
      this.storage = opts.storage === undefined ? globalThis.localStorage : opts.storage;
      this.device = opts.device || "";
      this.records = new Map(); // key -> server record (tombstones included)
      this.queue = []; // pending mutations, in order
      this.held = new Map(); // key -> {conflict, server, mine}
      this.waiters = new Map(); // mid -> [resolve]
      this.listeners = new Map();
      this.cursor = 0;
      this.online = true;
      this.localOk = true;
      this.sending = false;
      this.retryMs = 1000;
      this.flushDelay = opts.flushDelay ?? 300; // keystrokes within this window go as one save
      this.lastSavedAt = null;
      this.space = null;
      this.seqNo = 0;
      this.deviceId = this._load("device") || randomId().slice(0, 8);
      this._save("device", this.deviceId);
    }

    // ---------- events ----------
    on(name, fn) {
      if (!this.listeners.has(name)) this.listeners.set(name, new Set());
      this.listeners.get(name).add(fn);
      return () => this.listeners.get(name).delete(fn);
    }
    _emit(name, payload) {
      for (const fn of this.listeners.get(name) || []) {
        try {
          fn(payload);
        } catch (e) {
          console.error(e);
        }
      }
    }

    // ---------- local persistence ----------
    _k(name) {
      return `ursa-journal-server:${this.space || "?"}:${name}`;
    }
    _load(name) {
      try {
        const raw = this.storage?.getItem(this._k(name));
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    }
    _save(name, value) {
      try {
        if (!this.storage) throw new Error("no storage");
        this.storage.setItem(this._k(name), JSON.stringify(value));
        return true;
      } catch {
        return false;
      }
    }
    _persistQueue() {
      const ok = this._save("outbox", { queue: this.queue, held: [...this.held.values()] });
      if (ok !== this.localOk) {
        this.localOk = ok;
        this._status();
      }
      return ok;
    }
    _persistCache() {
      // Best effort: losing the cache only means downloading the journal again.
      this._save("cache", { cursor: this.cursor, records: [...this.records.values()] });
    }

    // ---------- startup ----------
    async open() {
      try {
        const info = await this._api("GET", "/api/info");
        this.space = info.space;
        this.build = info.build;
        this.lastBackup = info.lastBackup;
        this.storage?.setItem?.("ursa-journal-server:last-space", info.space);
      } catch (e) {
        if (e.status === 401) throw e;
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
      if (globalThis.addEventListener) {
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
      if (this.online) await this.pull().catch(() => {});
      this._listen();
      this._flush();
      this._status();
      return this;
    }

    // ---------- reading ----------
    /** Current view: server record overlaid with pending local changes. */
    get(type, id) {
      const k = key(type, id);
      let r = this.records.get(k) ? { ...this.records.get(k) } : null;
      const h = this.held.get(k);
      if (h) r = h.mine.deleted ? null : { ...(r || {}), ...h.mine, type, id, held: true };
      for (const m of this.queue) {
        if (m.type !== type || m.id !== id) continue;
        if (m.op === "delete") r = null;
        else if (m.op === "put") r = { ...(r || { type, id, version: 0 }), ...m.data, pending: true };
      }
      if (r && r.deletedAt) return null;
      return r;
    }
    all(type, filter) {
      const seen = new Set();
      const out = [];
      const consider = (id) => {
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
    backlinks(entryId) {
      return this.all("link", (l) => l.targetEntryId === entryId);
    }
    conflicts() {
      return [...this.held.values()];
    }

    // ---------- writing ----------
    newId() {
      return randomId();
    }
    _mid() {
      return `${this.deviceId}.${Date.now().toString(36)}.${(this.seqNo++).toString(36)}`;
    }
    _baseFor(type, id) {
      // The version the server will have once earlier queued mutations for this record apply.
      for (let i = this.queue.length - 1; i >= 0; i--) {
        const m = this.queue[i];
        if (m.type === type && m.id === id) return { chained: true, base: null };
      }
      const r = this.records.get(key(type, id));
      return { chained: false, base: r ? r.version : null };
    }
    _enqueue(m, group) {
      const k = key(m.type, m.id);
      if (this.held.has(k) && m.op !== "resolve") {
        // A conflicted record: keep the newest local version with the held copy until resolved.
        const h = this.held.get(k);
        h.mine = m.op === "delete" ? { deleted: true } : { ...h.mine, ...m.data };
        this._persistQueue();
        this._emit("change", { records: [this.get(m.type, m.id) || { type: m.type, id: m.id, deletedAt: true }], origin: "local" });
        return Promise.resolve({ status: "held" });
      }
      // Coalesce with a not-yet-sent put for the same record.
      const last = this.queue.findLast?.((x) => x.type === m.type && x.id === m.id) ?? [...this.queue].reverse().find((x) => x.type === m.type && x.id === m.id);
      if (m.op === "put" && last && last.op === "put" && !last.sent && (last.group || null) === (group || null)) {
        Object.assign(last.data, m.data);
        this._persistQueue();
        this._emit("change", { records: [this.get(m.type, m.id)], origin: "local" });
        this._status();
        this._later();
        return new Promise((res) => this._wait(last.mid, res));
      }
      const { chained, base } = this._baseFor(m.type, m.id);
      Object.assign(m, { mid: this._mid(), base, chained, device: this.device || undefined, group });
      this.queue.push(m);
      const persisted = this._persistQueue();
      this._emit("change", { records: [this.get(m.type, m.id) || { type: m.type, id: m.id, deletedAt: true }], origin: "local" });
      this._status();
      if (!persisted) this._emit("local-unavailable", { type: m.type, id: m.id });
      this._later();
      return new Promise((res) => this._wait(m.mid, res));
    }
    _wait(mid, res) {
      if (!this.waiters.has(mid)) this.waiters.set(mid, []);
      this.waiters.get(mid).push(res);
    }

    /** Create or change a record. `data` holds only the fields that change for an existing record. */
    put(type, id, data) {
      const current = this.get(type, id);
      const full = { ...(current ? strip(current) : {}), ...data };
      return this._enqueue({ op: "put", type, id, data: full });
    }
    /** Delete. Resolves {status:"protected", detail} when comments or links would go with it. */
    remove(type, id, { confirm = false } = {}) {
      return this._enqueue({ op: "delete", type, id, confirm });
    }
    mergeTopic(fromId, intoId) {
      return this._enqueue({ op: "merge", type: "topic", id: fromId, into: intoId, confirm: true });
    }
    /** Several changes applied together or not at all (e.g. new text plus moved fragments). */
    atomic(fn) {
      const ops = [];
      fn({
        put: (type, id, data) => ops.push({ op: "put", type, id, data }),
        remove: (type, id, o = {}) => ops.push({ op: "delete", type, id, confirm: !!o.confirm }),
      });
      // Typing before a marked passage produces one such group per keystroke: fold it into the
      // previous group while that one has not been sent yet.
      const last = this.queue[this.queue.length - 1];
      const prev = last?.group ? this.queue.filter((m) => m.group === last.group) : null;
      if (prev && prev.every((m) => !m.sent && m.op === "put") && ops.every((o) => o.op === "put") && !ops.some((o) => this.held.has(key(o.type, o.id)))) {
        for (const o of ops) {
          const twin = prev.find((m) => m.type === o.type && m.id === o.id);
          if (twin) Object.assign(twin.data, o.data);
          else {
            const current = this.get(o.type, o.id);
            const { chained, base } = this._baseFor(o.type, o.id);
            this.queue.push({ ...o, data: { ...(current ? strip(current) : {}), ...o.data }, mid: this._mid(), base, chained, device: this.device || undefined, group: last.group });
          }
        }
        this._persistQueue();
        this._emit("change", { records: ops.map((o) => this.get(o.type, o.id)).filter(Boolean), origin: "local" });
        this._status();
        this._later();
        return Promise.all(this.queue.filter((m) => m.group === last.group).map((m) => new Promise((res) => this._wait(m.mid, res))));
      }
      const group = this._mid();
      return Promise.all(
        ops.map((o) => {
          if (o.op === "delete") return this._enqueue({ op: "delete", type: o.type, id: o.id, confirm: o.confirm }, group);
          const current = this.get(o.type, o.id);
          return this._enqueue({ op: "put", type: o.type, id: o.id, data: { ...(current ? strip(current) : {}), ...o.data } }, group);
        }),
      );
    }

    /** New entry from the first words: date, time and time zone of this device. */
    createEntry(text, extra = {}) {
      const id = this.newId();
      const p = this.put("entry", id, { ...localNow(), kind: null, title: null, doc: null, meta: null, text, ...extra });
      return { id, saved: p };
    }

    /** Keep mine / take theirs / save a merged version. Resolves the server conflict record too. */
    async resolveConflict(type, id, choice) {
      const k = key(type, id);
      const h = this.held.get(k);
      if (!h) return;
      this.held.delete(k);
      const server = this.records.get(k);
      if (choice !== "theirs") {
        const data = choice === "mine" ? h.mine : choice;
        if (data.deleted) this.queue.push({ op: "delete", type, id, confirm: true, mid: this._mid(), base: server?.version ?? null });
        else this.queue.push({ op: "put", type, id, data: { ...strip(server || {}), ...data }, mid: this._mid(), base: server?.version ?? null });
      }
      if (h.conflict) this.queue.push({ op: "resolve", type: "conflict", id: h.conflict.id, mid: this._mid(), base: null });
      this._persistQueue();
      this._emit("change", { records: [this.get(type, id) || { type, id, deletedAt: true }], origin: "local" });
      this._status();
      this._flush();
    }

    // ---------- photos ----------
    /** Uploads a photo now (needs the network). Resolves the attachment record. */
    async uploadPhoto(blob, { entryId = null, width = null, height = null } = {}) {
      const id = this.newId();
      const headers = { "Content-Type": blob.type || "image/jpeg", "X-Journal-Client": "1" };
      if (entryId) headers["X-Entry-Id"] = entryId;
      if (width) headers["X-Width"] = String(width);
      if (height) headers["X-Height"] = String(height);
      const res = await this.fetch(`${this.base}/api/attachments/${id}/content`, { method: "PUT", headers, body: blob, credentials: "same-origin" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw Object.assign(new Error(body.error || `upload failed ${res.status}`), { status: res.status });
      this._apply([body.record], "local");
      return body.record;
    }
    photoUrl(id) {
      return `${this.base}/api/attachments/${id}/content`;
    }

    // ---------- network ----------
    async _api(method, path, body) {
      const res = await this.fetch(`${this.base}${path}`, {
        method,
        credentials: "same-origin",
        headers: body ? { "Content-Type": "application/json", "X-Journal-Client": "1" } : { "X-Journal-Client": "1" },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (res.status === 401) {
        this._emit("signed-out", {});
        throw Object.assign(new Error("signed out"), { status: 401 });
      }
      const json = await res.json().catch(() => null);
      if (!res.ok) throw Object.assign(new Error(json?.error || `HTTP ${res.status}`), { status: res.status, body: json });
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

    _apply(records, origin) {
      const changed = [];
      for (const r of records) {
        if (!r) continue;
        const k = key(r.type, r.id);
        const old = this.records.get(k);
        if (old && old.seq >= r.seq) continue;
        this.records.set(k, r);
        changed.push(r);
      }
      if (changed.length) this._emit("change", { records: changed.map((r) => this.get(r.type, r.id) || r), origin });
    }

    _listen() {
      if (this.listening) return;
      this.listening = true;
      const loop = async () => {
        for (;;) {
          try {
            const res = await this.fetch(`${this.base}/api/events`, { credentials: "same-origin", headers: { Accept: "text/event-stream" } });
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

    _later() {
      clearTimeout(this.flushTimer);
      this.flushTimer = setTimeout(() => this._flush(), this.flushDelay);
    }

    async _flush() {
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
              atomic: batch.length > 1 && !!batch[0].group,
              mutations: batch.map(({ mid, type, id, op, base, data, confirm, into, device }) => ({ mid, type, id, op, base, data, confirm, into, device })),
            });
          } catch (e) {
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
          const results = new Map(out.results.map((r) => [r.mid, r]));
          for (const m of batch) this._finish(m, results.get(m.mid));
          this.lastSavedAt = new Date().toISOString();
          this._persistQueue();
          this._persistCache();
        }
      } finally {
        this.sending = false;
        this._status();
      }
    }

    _nextBatch() {
      const first = this.queue[0];
      if (first.group) return this.queue.filter((m) => m.group === first.group);
      const batch = [];
      const keys = new Set();
      for (const m of this.queue) {
        // One mutation per record per batch: the next one needs the version this one produces.
        if (m.group || batch.length >= 50 || keys.has(key(m.type, m.id))) break;
        keys.add(key(m.type, m.id));
        batch.push(m);
      }
      return batch;
    }

    _finish(m, r) {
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
        let mine = m.op === "delete" ? { deleted: true } : { ...m.data };
        for (const x of later) mine = x.op === "delete" ? { deleted: true } : { ...mine, ...x.data };
        // Hold the local version before announcing the server's: a view that redraws on that
        // announcement must still read what was typed here.
        this.held.set(k, { type: m.type, id: m.id, mine, server: r.server, conflict: r.conflict });
        if (r.server) this._apply([r.server], "remote");
        if (r.conflict) this._apply([r.conflict], "remote");
        this._emit("conflict", this.held.get(k));
      }
      if (r.status === "protected" || r.status === "exists" || r.status === "invalid" || r.status === "missing" || r.status === "rolled-back") {
        this._emit(r.status === "invalid" || r.status === "missing" ? "error" : r.status, { mutation: m, result: r });
        this._emit("change", { records: [this.get(m.type, m.id) || { type: m.type, id: m.id, deletedAt: true }], origin: "local" });
      }
      for (const res of this.waiters.get(m.mid) || []) res(r);
      this.waiters.delete(m.mid);
    }

    // ---------- status ----------
    status() {
      let state = "saved";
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
    _status() {
      const s = this.status();
      const sig = JSON.stringify([s.state, s.pending, s.conflicts, s.localSaving]);
      if (sig === this.lastSig) return;
      this.lastSig = sig;
      this._emit("status", s);
    }

    /** Text of everything not yet confirmed by the server, for a Copy button. */
    unsavedText() {
      const parts = [];
      for (const m of this.queue) if (m.type === "entry" && m.data?.text) parts.push(m.data.text);
      for (const h of this.held.values()) if (h.type === "entry" && h.mine?.text) parts.push(h.mine.text);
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

  const SERVER_FIELDS = ["type", "id", "version", "createdAt", "updatedAt", "deletedAt", "seq", "pending", "held", "uploaded", "nameKey", "mergedInto"];
  function strip(r) {
    const o = { ...r };
    for (const f of SERVER_FIELDS) delete o[f];
    return o;
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  globalThis.UrsaJournalStore = {
    open: (opts = {}) => new Store(opts).open(),
    Store,
    ids,
    topicKey,
    localNow,
    ORDER,
  };
})();
