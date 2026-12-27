// Two versions of the diary for comparison: a git revision unpacked beside this checkout,
// or the live diary beside the next version (`platform/`).
import { $ } from "bun";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { closeEngine } from "./device";
import { startDiary, type Diary } from "./diary";

const repo = resolve(import.meta.dir, "../../..");
/**
 * Takes `--against <revision>` or `--next` out of the command line; the remaining words narrow
 * what is drawn. With `--next` the reference is the live diary of this checkout.
 */
export function options() {
  const words = process.argv.slice(2);
  const later = words.indexOf("--next");
  if (later >= 0) return { words: words.toSpliced(later, 1), against: "the live diary", next: true };
  const flag = words.indexOf("--against");
  const against = flag < 0 ? undefined : words.splice(flag, 2)[1]!;
  return { words, against, next: false };
}
export async function eachSide({ against, next }: { against?: string; next: boolean }, run: (diary: Diary, side: string) => Promise<void>) {
  const copy = against && !next && (await mkdtemp(join(tmpdir(), "journal-reference-")));
  try {
    if (copy) await $`git -C ${repo} archive ${against} | tar -x -C ${copy}`;
    const reference = next ? repo : copy;
    for (const [side, root] of [...(reference ? [["reference", reference]] : []), ["current", next ? "next" : repo]] as [string, string][]) {
      const diary = await startDiary(root);
      try {
        await run(diary, side);
      } finally {
        await closeEngine();
        await diary.stop();
      }
    }
  } finally {
    if (copy) await rm(copy, { recursive: true, force: true });
  }
}
