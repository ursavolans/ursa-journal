import { expect, test } from "bun:test";
import { Journal } from "~/data/journal";
import { LocalStore } from "~/data/local-store";
import { createLocalHttp } from "~/server/http";

function memStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => void map.delete(k),
    setItem: (k: string, v: string) => void map.set(k, v),
  };
}

test("LocalStore persists entries, topics, practices and supports backup/restore", async () => {
  const storage = memStorage();
  const store = await new LocalStore(storage).open();
  expect(store.localOnly).toBe(true);
  expect(store.status().label).toBe("On this device");

  const journal = new Journal(store);
  const entry = journal.blank("2026-12-23");
  entry.text = "Запись только на этом устройстве.";
  entry.tags.push({ name: "Дом", pos: 0 });
  journal.entries.unshift(entry);
  journal.sync();

  // Reopen against the same storage: entry and topic survive.
  const store2 = await new LocalStore(storage).open();
  const journal2 = new Journal(store2);
  expect(journal2.entries).toHaveLength(1);
  expect(journal2.entries[0]!.text).toBe("Запись только на этом устройстве.");
  expect(journal2.topics()).toEqual(["Дом"]);

  // Export backup and restore into a brand new empty storage.
  const backupJson = await store2.exportBackup();
  const fresh = await new LocalStore(memStorage()).open();
  const restored = await fresh.importBackup(backupJson);
  expect(restored.entries).toBe(1);
  const journal3 = new Journal(fresh);
  expect(journal3.entries[0]!.text).toBe("Запись только на этом устройстве.");
});

test("createLocalHttp serves shell with ursa-local meta and disables server data routes", async () => {
  const http = createLocalHttp({ log: () => {} });
  const page = async () =>
    new Response("<!doctype html><html><head><title>Ursa</title></head><body></body></html>", {
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });

  const home = await http.fetch(new Request("http://local.test/"), undefined, page);
  expect(home.status).toBe(200);
  expect(await home.text()).toContain('<meta name="ursa-local" content="1">');

  const api = await http.fetch(new Request("http://local.test/api/info"), undefined, page);
  expect(api.status).toBe(404);

  const mcp = await http.fetch(new Request("http://local.test/mcp"), undefined, page);
  expect(mcp.status).toBe(404);

  const health = await http.fetch(new Request("http://local.test/healthz"), undefined, page);
  expect(health.status).toBe(200);
});
