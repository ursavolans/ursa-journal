import { expect, test } from "bun:test";
import { localDatabase } from "../prod/local-data";
import { startBuilt } from "./built";

test("fixtures and schema resets require separate local databases", () => {
  for (const name of ["ursa_journal_platform_demo", "ursa_journal_platform_test"] as const) {
    const local = `postgres://localhost:5432/${name}`;
    expect(localDatabase(local, name)).toBe(local);
    for (const value of [
      undefined,
      "invalid",
      "postgres://localhost/ursa_journal",
      `postgres://remote.invalid/${name}`,
      `${local}?host=remote.invalid`,
      `${local}?database=ursa_journal`,
    ])
      expect(() => localDatabase(value, name)).toThrow("Refusing to modify data");
  }
  expect(() =>
    localDatabase("postgres://localhost/ursa_journal_platform_demo", "ursa_journal_platform_test"),
  ).toThrow();
  expect(() =>
    localDatabase("postgres://localhost/ursa_journal_platform_test", "ursa_journal_platform_demo"),
  ).toThrow();
});

test("browser suites reject a configured server before starting", async () => {
  const previous = process.env.JOURNAL_URL;
  try {
    process.env.JOURNAL_URL = "https://example.invalid";
    await expect(startBuilt()).rejects.toThrow("Remote test targets are disabled");
  } finally {
    if (previous === undefined) delete process.env.JOURNAL_URL;
    else process.env.JOURNAL_URL = previous;
  }
});
