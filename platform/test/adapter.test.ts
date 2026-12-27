// The browser adapter (src/data/journal-store.ts) against the real server, as two devices.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import * as A from "../src/lib/anchors";
import { localNow, openJournal } from "../src/data/journal-store";
import { makeApp, resetDb, signIn } from "./helpers";

class MemoryStorage {
  m = new Map<string, string>();
  broken = false;
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    if (this.broken) throw new DOMException("quota", "QuotaExceededError");
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

let h: Awaited<ReturnType<typeof makeApp>>;
beforeAll(async () => {
  await resetDb();
  h = await makeApp();
});
afterAll(async () => h.cleanup());

const until = async (cond: () => boolean, ms = 3000) => {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error("timeout");
    await Bun.sleep(10);
  }
  return Date.now() - t0;
};

/** A device whose network can be switched off. */
async function device(name: string, storage = new MemoryStorage()) {
  const session = await signIn(h.app);
  const net = { up: true };
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!net.up) throw new TypeError("Load failed");
    return session.fetch(input, init);
  }) as typeof fetch;
  const store = await openJournal({ fetch: f, storage, device: name });
  return { store, net, storage, session };
}

describe("adapter", () => {
  let ipad: Awaited<ReturnType<typeof device>>;
  let mac: Awaited<ReturnType<typeof device>>;
  beforeAll(async () => {
    ipad = await device("iPad");
    mac = await device("Mac");
  });

  test("an entry written on one device appears on the other; Saved only after the server confirms", async () => {
    const states: string[] = [];
    ipad.store.on("status", (s: any) => states.push(s.state));
    const { id, saved } = ipad.store.createEntry("Утро. Иней на берёзе.");
    expect(ipad.store.status().state).toBe("saving");
    const r = await saved;
    expect(r.status).toBe("ok");
    expect(ipad.store.status().state).toBe("saved");
    expect(states.indexOf("saving")).toBeLessThan(states.lastIndexOf("saved"));
    const ms = await until(() => !!mac.store.get("entry", id));
    expect(mac.store.get("entry", id)!.text).toBe("Утро. Иней на берёзе.");
    console.log(`  delivery to second device (in-process): ${ms} ms`);
  });

  test("typing offline is kept locally, survives a reload and is sent once when the network returns", async () => {
    const { id, saved } = ipad.store.createEntry("Начало");
    await saved;
    ipad.net.up = false;
    for (const t of ["Начало. Пишу", "Начало. Пишу без сети", "Начало. Пишу без сети, дальше."])
      ipad.store.put("entry", id, { text: t });
    await until(() => ipad.store.status().state === "offline");
    // Reload the page while offline: a fresh adapter over the same local storage.
    const reloaded = await openJournal({
      fetch: (async (i: any, o: any) => {
        if (!ipad.net.up) throw new TypeError("Load failed");
        return ipad.session.fetch(i, o);
      }) as typeof fetch,
      storage: ipad.storage,
      device: "iPad",
    });
    expect(reloaded.get("entry", id)!.text).toBe("Начало. Пишу без сети, дальше.");
    ipad.store.stopped = true;
    ipad.net.up = true;
    reloaded.kick();
    await until(() => reloaded.status().state === "saved" && reloaded.status().pending === 0, 5000);
    await until(() => mac.store.get("entry", id)?.text === "Начало. Пишу без сети, дальше.");
    // The first offline attempt may have reached the server, so it is retried as is, then the rest.
    expect(mac.store.get("entry", id)!.version).toBeLessThanOrEqual(3);
    expect(mac.store.all("entry", (e: any) => e.text.startsWith("Начало")).length).toBe(1);
    ipad.store = reloaded;
  });

  test("a lost response is retried without a duplicate", async () => {
    let dropOnce = true;
    const session = await signIn(h.app);
    const flaky = (async (i: any, o: any) => {
      const res = await session.fetch(i, o);
      if (dropOnce && String(i).includes("/api/sync")) {
        dropOnce = false;
        throw new TypeError("Load failed"); // the server saved it, the answer never arrived
      }
      return res;
    }) as typeof fetch;
    const phone = await openJournal({
      fetch: flaky,
      storage: new MemoryStorage(),
      device: "phone",
    });
    const { id } = phone.createEntry("Один раз");
    await until(() => phone.status().state === "saved" && !phone.status().pending, 5000);
    expect(phone.get("entry", id)!.version).toBe(1);
    await until(() => !!mac.store.get("entry", id));
    expect(mac.store.all("entry", (e: any) => e.text === "Один раз").length).toBe(1);
    phone.stopped = true;
  });

  test("two devices change one entry: both versions are shown, nothing is lost, typing is not overwritten", async () => {
    const { id, saved } = mac.store.createEntry("Общий абзац");
    await saved;
    await until(() => !!ipad.store.get("entry", id));
    ipad.net.up = false;
    ipad.store.put("entry", id, { text: "Общий абзац — правка iPad" });
    await mac.store.put("entry", id, { text: "Общий абзац — правка Mac" });
    // What a view reads at every announcement, as the journal does when it redraws.
    const seen = new Set<string>();
    const off = ipad.store.on("change", () => seen.add(ipad.store.get("entry", id)!.text));
    ipad.net.up = true;
    ipad.store.kick();
    await until(() => ipad.store.status().state === "conflict", 5000);
    off?.();
    expect([...seen]).toEqual(["Общий абзац — правка iPad"]);
    const [c] = ipad.store.conflicts();
    expect(c!.mine.text).toBe("Общий абзац — правка iPad");
    expect(c!.server!.text).toBe("Общий абзац — правка Mac");
    // The iPad still shows what was typed there.
    expect(ipad.store.get("entry", id)!.text).toBe("Общий абзац — правка iPad");
    // Further typing on the conflicted entry is kept with the held version.
    ipad.store.put("entry", id, { text: "Общий абзац — правка iPad, ещё" });
    expect(ipad.store.conflicts()[0]!.mine.text).toBe("Общий абзац — правка iPad, ещё");
    ipad.store.resolveConflict("entry", id, {
      text: "Общий абзац — правка Mac\nОбщий абзац — правка iPad, ещё",
    });
    await until(() => mac.store.get("entry", id)?.text.includes("iPad, ещё"), 5000);
    expect(ipad.store.status().state).toBe("saved");
  });

  test("without local storage the adapter says so and offers the unsent text", async () => {
    const storage = new MemoryStorage();
    const session = await signIn(h.app);
    const net = { up: true };
    const f = (async (i: any, o: any) => {
      if (!net.up) throw new TypeError("Load failed");
      return session.fetch(i, o);
    }) as typeof fetch;
    storage.broken = true;
    const st = await openJournal({ fetch: f, storage, device: "private" });
    expect(st.status().localSaving).toBe(false);
    net.up = false;
    const events: unknown[] = [];
    st.on("local-unavailable", (e: unknown) => events.push(e));
    st.createEntry("Текст, который нельзя потерять");
    expect(events.length).toBe(1);
    expect(st.unsavedText()).toContain("нельзя потерять");
    st.stopped = true;
  });

  test("protected deletion is reported, not performed", async () => {
    const { id } = mac.store.createEntry("Фраза с обсуждением.");
    const fid = mac.store.newId();
    mac.store.put("fragment", fid, {
      entryId: id,
      ...A.makeAnchor("Фраза с обсуждением.", 0, 5),
      signs: ["?"],
    });
    mac.store.put("comment", mac.store.newId(), {
      fragmentId: fid,
      writtenAt: localNow().writtenAt,
      tz: localNow().tz,
      text: "Почему?",
    });
    const r = await mac.store.remove("fragment", fid);
    expect(r.status).toBe("protected");
    expect(mac.store.get("fragment", fid)).not.toBeNull();
    const ok = await mac.store.remove("fragment", fid, { confirm: true });
    expect(ok.status).toBe("ok");
    expect(mac.store.all("comment", (c: any) => c.fragmentId === fid).length).toBe(0);
  });
});

describe("anchors", () => {
  const text = "Утро. Иней на берёзе.\nХочу снимать её каждый день.";
  const mark = A.makeAnchor(text, text.indexOf("Иней"), text.indexOf("берёзе.") + 7);

  test("editing text before a passage moves it", () => {
    const next = "Сегодня рано.\n" + text;
    const [m] = A.rebase(text, next, [mark]);
    expect(next.slice(m.start, m.end)).toBe("Иней на берёзе.");
  });
  test("editing inside a passage keeps it around the new words", () => {
    const next = text.replace("на берёзе", "на старой берёзе");
    const [m] = A.rebase(text, next, [mark]);
    expect(next.slice(m.start, m.end)).toBe("Иней на старой берёзе.");
  });
  test("deleting the whole passage reports it as removed", () => {
    const next = text.replace("Иней на берёзе.", "");
    expect(A.rebase(text, next, [mark])[0].removed).toBe(true);
  });
  test("emoji and line breaks before the passage", () => {
    const next = "🌲🌲\r\n\n" + text;
    const [m] = A.rebase(text, next, [mark]);
    expect(next.slice(m.start, m.end)).toBe("Иней на берёзе.");
  });
  test("re-anchoring by quote and context after offsets drift", () => {
    const changed = "Иней на берёзе. " + text; // the same words twice
    const found = A.reanchor(changed, mark)!;
    expect(changed.slice(found.start, found.end)).toBe("Иней на берёзе.");
    expect(found.start).toBe(changed.lastIndexOf("Иней на берёзе."));
  });
});
