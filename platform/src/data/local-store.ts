// Local-only journal store: keeps all records in localStorage and all photographs in IndexedDB.
// Nothing ever leaves the browser. Implements the same interface as Store in journal-store.ts.
import type { RecordType } from "~/server/records";
import type { Data, SaveResult, Status } from "./journal-store";

type BatchOp = {
  op: "put" | "delete" | "merge";
  type: RecordType;
  id: string;
  data?: Data;
  confirm?: boolean;
  into?: string;
};

type StoredPhoto = {
  id: string;
  blob: Blob;
  width?: number | null;
  height?: number | null;
  createdAt: string;
};

type BackupPayload = {
  version: 1;
  exportedAt: string;
  records: Data[];
  photos: { id: string; dataUrl: string; width?: number | null; height?: number | null }[];
};

const STORAGE_KEY = "ursa-local:records";
const PHOTO_DB = "ursa-local-photos";
const PHOTO_STORE = "photos";

function openPhotoDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(PHOTO_DB, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(PHOTO_STORE)) {
          req.result.createObjectStore(PHOTO_STORE, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function putPhoto(item: StoredPhoto): Promise<void> {
  const db = await openPhotoDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(PHOTO_STORE, "readwrite");
    tx.objectStore(PHOTO_STORE).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

async function getAllPhotos(): Promise<StoredPhoto[]> {
  const db = await openPhotoDb();
  if (!db) return [];
  return new Promise((resolve) => {
    const tx = db.transaction(PHOTO_STORE, "readonly");
    const req = tx.objectStore(PHOTO_STORE).getAll();
    req.onsuccess = () => resolve((req.result as StoredPhoto[]) ?? []);
    req.onerror = () => resolve([]);
  });
}

async function deletePhoto(id: string): Promise<void> {
  const db = await openPhotoDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(PHOTO_STORE, "readwrite");
    tx.objectStore(PHOTO_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

async function clearPhotos(): Promise<void> {
  const db = await openPhotoDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(PHOTO_STORE, "readwrite");
    tx.objectStore(PHOTO_STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, b64] = dataUrl.split(",");
  const mime = header?.match(/data:([^;]+)/)?.[1] ?? "image/jpeg";
  const bin = atob(b64 ?? "");
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

const key = (type: string, id: string) => `${type}:${id}`;

export class LocalStore {
  readonly localOnly = true;
  readonly space = "local";
  stopped = false;
  private records = new Map<string, Data>();
  private photoUrls = new Map<string, string>();
  private listeners = new Map<string, Set<(ev: any) => void>>();
  private storage: Storage | null;
  private localOk = true;
  private lastSavedAt: string | null = null;

  constructor(storage?: Storage | null) {
    this.storage =
      storage !== undefined ? storage : typeof localStorage !== "undefined" ? localStorage : null;
  }

  async open(): Promise<this> {
    try {
      if (typeof navigator !== "undefined" && navigator.storage?.persist) {
        void navigator.storage.persist().catch(() => {});
      }
    } catch {}
    this.load();
    await this.hydratePhotos();
    return this;
  }

  private load() {
    this.records.clear();
    try {
      const raw = this.storage?.getItem(STORAGE_KEY);
      if (raw) {
        const list = JSON.parse(raw) as Data[];
        if (Array.isArray(list)) {
          for (const r of list) {
            if (r && r.type && r.id) this.records.set(key(r.type, r.id), r);
          }
        }
      }
      this.localOk = true;
    } catch {
      this.localOk = false;
    }
  }

  private persist() {
    try {
      const list = [...this.records.values()];
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(list));
      this.localOk = true;
      this.lastSavedAt = new Date().toISOString();
    } catch {
      this.localOk = false;
    }
    this.emit("status", this.status());
  }

  private async hydratePhotos() {
    for (const url of this.photoUrls.values()) {
      if (url.startsWith("blob:")) URL.revokeObjectURL(url);
    }
    this.photoUrls.clear();
    const all = await getAllPhotos();
    for (const p of all) {
      if (typeof URL !== "undefined" && URL.createObjectURL) {
        this.photoUrls.set(p.id, URL.createObjectURL(p.blob));
      }
    }
  }

  on(event: string, fn: (ev: any) => void): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(fn);
    return () => set!.delete(fn);
  }

  private emit(event: string, payload: unknown) {
    for (const fn of this.listeners.get(event) ?? []) fn(payload);
  }

  newId(): string {
    const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
    const bytes = new Uint8Array(18);
    crypto.getRandomValues(bytes);
    let out = "";
    for (const b of bytes) out += chars[b % chars.length];
    return out;
  }

  all(type?: RecordType): Data[] {
    const out: Data[] = [];
    for (const r of this.records.values()) {
      if (r.deletedAt) continue;
      if (!type || r.type === type) out.push(r);
    }
    return out;
  }

  get(type: RecordType, id: string): Data | null {
    const r = this.records.get(key(type, id));
    return r && !r.deletedAt ? r : null;
  }

  private applyOp(op: BatchOp) {
    const now = new Date().toISOString();
    const k = key(op.type, op.id);
    if (op.op === "delete") {
      this.records.delete(k);
      if (op.type === "attachment") {
        const url = this.photoUrls.get(op.id);
        if (url?.startsWith("blob:")) URL.revokeObjectURL(url);
        this.photoUrls.delete(op.id);
        void deletePhoto(op.id);
      }
      return;
    }
    if (op.op === "merge" && op.type === "topic" && op.into) {
      this.records.delete(k);
      for (const r of this.records.values()) {
        if (r.type === "entryTopic" && r.topicId === op.id) r.topicId = op.into;
      }
      return;
    }
    const prev = this.records.get(k);
    const next: Data = {
      ...prev,
      ...op.data,
      type: op.type,
      id: op.id,
      createdAt: prev?.createdAt ?? now,
      updatedAt: now,
      deletedAt: null,
    };
    this.records.set(k, next);
  }

  put(type: RecordType, id: string, fields: Data): Promise<SaveResult> {
    this.applyOp({ op: "put", type, id, data: fields });
    this.persist();
    return Promise.resolve({ status: "ok" });
  }

  createEntry(text: string, extra: Data = {}): { id: string; saved: Promise<SaveResult> } {
    const id = this.newId();
    const saved = this.put("entry", id, { text, ...extra });
    return { id, saved };
  }

  remove(type: RecordType, id: string, _opts?: { confirm?: boolean }): Promise<SaveResult> {
    this.applyOp({ op: "delete", type, id });
    this.persist();
    return Promise.resolve({ status: "ok" });
  }

  mergeTopic(fromId: string, intoId: string): Promise<SaveResult> {
    this.applyOp({ op: "merge", type: "topic", id: fromId, into: intoId });
    this.persist();
    return Promise.resolve({ status: "ok" });
  }

  atomic(
    fn: (tx: {
      put: (type: RecordType, id: string, fields: Data) => void;
      remove: (type: RecordType, id: string, opts?: { confirm?: boolean }) => void;
    }) => void,
  ): Promise<SaveResult[]> {
    const ops: BatchOp[] = [];
    fn({
      put: (type, id, data) => ops.push({ op: "put", type, id, data }),
      remove: (type, id, opts) => ops.push({ op: "delete", type, id, confirm: opts?.confirm }),
    });
    for (const op of ops) this.applyOp(op);
    this.persist();
    return Promise.resolve(ops.map(() => ({ status: "ok" as const })));
  }

  kick() {}

  async uploadPhoto(blob: Blob, meta?: { entryId?: string; width?: number; height?: number }) {
    const id = this.newId();
    const createdAt = new Date().toISOString();
    await putPhoto({
      id,
      blob,
      width: meta?.width ?? null,
      height: meta?.height ?? null,
      createdAt,
    });
    if (typeof URL !== "undefined" && URL.createObjectURL) {
      this.photoUrls.set(id, URL.createObjectURL(blob));
    }
    void this.put("attachment", id, {
      entryId: meta?.entryId ?? null,
      mime: blob.type || "image/jpeg",
      bytes: blob.size,
      width: meta?.width ?? null,
      height: meta?.height ?? null,
      createdAt,
    });
    return { id };
  }

  photoUrl(id: string): string {
    return this.photoUrls.get(id) ?? "";
  }

  conflicts(): any[] {
    return [];
  }

  async resolveConflict() {}

  status(): Status {
    return {
      state: "saved",
      label: "On this device",
      pending: 0,
      conflicts: 0,
      localSaving: this.localOk,
      lastSavedAt: this.lastSavedAt,
      space: this.space,
    };
  }

  unsavedText(): string {
    return "";
  }

  async signOut() {}

  async exportBackup(): Promise<string> {
    const photosRaw = await getAllPhotos();
    const photos: BackupPayload["photos"] = [];
    for (const p of photosRaw) {
      photos.push({
        id: p.id,
        dataUrl: await blobToDataUrl(p.blob),
        width: p.width ?? null,
        height: p.height ?? null,
      });
    }
    const payload: BackupPayload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      records: [...this.records.values()].filter((r) => !r.deletedAt),
      photos,
    };
    return JSON.stringify(payload, null, 2);
  }

  async importBackup(jsonText: string): Promise<{ entries: number; photos: number }> {
    const parsed = JSON.parse(jsonText) as Partial<BackupPayload>;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.records)) {
      throw new Error("Invalid backup file");
    }
    this.records.clear();
    for (const r of parsed.records) {
      if (r && typeof r.type === "string" && typeof r.id === "string") {
        this.records.set(key(r.type, r.id), r);
      }
    }
    await clearPhotos();
    const photos = Array.isArray(parsed.photos) ? parsed.photos : [];
    for (const p of photos) {
      if (!p || typeof p.id !== "string" || typeof p.dataUrl !== "string") continue;
      await putPhoto({
        id: p.id,
        blob: dataUrlToBlob(p.dataUrl),
        width: p.width ?? null,
        height: p.height ?? null,
        createdAt: new Date().toISOString(),
      });
    }
    await this.hydratePhotos();
    this.persist();
    this.emit("change", { origin: "remote", records: [...this.records.values()] });
    return {
      entries: [...this.records.values()].filter((r) => r.type === "entry" && !r.deletedAt).length,
      photos: photos.length,
    };
  }
}
