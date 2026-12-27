// Measuring the sheet. The text lives in a plain <textarea>; an invisible copy of it (the mirror)
// has the same type and width, so the browser itself says where every character stands. With a
// photograph inside the text there are two fields, above and below it. Both hold the whole text
// and show their part, so selection, clipboard and passage offsets never change.
import type { Editor } from "@tiptap/react";
import { plainToPm, rectsForPlainRange } from "~/lib/tiptap-doc";

export class Surface {
  page!: HTMLElement;
  mirror: HTMLElement | null = null;
  upper: HTMLTextAreaElement | null = null;
  lower: HTMLTextAreaElement | null = null;
  rich: Editor | null = null;
  dot!: HTMLButtonElement;
  add!: HTMLButtonElement;
  /** The field being written in (legacy textarea mode). */
  field: HTMLTextAreaElement | null = null;
  /** Offset where the photograph parts the text, or -1, and the height it takes. */
  splitAt = -1;
  gap = 0;
  /** Where the line under the pointer or the cursor begins. */
  point = 0;
  /** Caret before the edit that is about to happen: tells apart repeated letters. */
  before: number | null = null;
  /** Last text/width/size measured for textarea height, so touch selection is never disrupted. */
  measured: { text: string; width: number; size: string } | null = null;

  rects(start: number, end: number): DOMRect[] {
    if (this.rich) return rectsForPlainRange(this.rich, start, end);
    if (!this.mirror?.firstChild) return [];
    if (this.splitAt >= 0 && this.gap && start < this.splitAt && end > this.splitAt)
      return [...this.rects(start, this.splitAt), ...this.rects(this.splitAt, end)];
    const node = this.mirror.firstChild;
    const length = node.textContent!.length;
    const range = document.createRange();
    range.setStart(node, Math.min(start, length));
    range.setEnd(node, Math.min(end, length));
    return [...range.getClientRects()].map((r) =>
      this.gap && start >= this.splitAt ? new DOMRect(r.x, r.y + this.gap, r.width, r.height) : r,
    );
  }
  get lineHeight() {
    const el = this.rich?.view.dom ?? this.field;
    return el ? parseFloat(getComputedStyle(el).lineHeight) || 32 : 32;
  }
  get top() {
    if (this.rich) return this.rich.view.dom.getBoundingClientRect().top;
    return this.mirror ? this.mirror.getBoundingClientRect().top : 0;
  }
  get contentHeight() {
    if (this.rich) {
      // The editor is taller than its words, so that a tap below them starts writing.
      const { dom } = this.rich.view;
      const last = dom.lastElementChild;
      return last
        ? last.getBoundingClientRect().bottom - dom.getBoundingClientRect().top
        : dom.offsetHeight;
    }
    return this.mirror ? this.mirror.offsetHeight : 0;
  }
  get textLength() {
    if (this.rich) return this.rich.state.doc.textContent.length;
    return this.mirror?.firstChild?.textContent?.length ?? 0;
  }
  focus() {
    if (this.rich) this.rich.commands.focus();
    else this.field?.focus();
  }
  select(start: number, end = start) {
    if (this.rich) {
      const doc = this.rich.state.doc;
      this.rich.commands.setTextSelection({
        from: plainToPm(doc, start),
        to: plainToPm(doc, end),
      });
      return;
    }
    this.field?.setSelectionRange(start, end);
  }
  get collapsed() {
    if (this.rich) return this.rich.state.selection.empty;
    return !this.field || this.field.selectionStart === this.field.selectionEnd;
  }
  /** With a photograph inside the text, the caret belongs to the field that shows its line. */
  followCaret() {
    const { field, lower } = this;
    if (!field || !this.gap || !lower || document.activeElement !== field || !this.collapsed)
      return;
    const index = field.selectionStart;
    const next = index < this.splitAt ? this.upper : lower;
    if (!next || next === field) return;
    next.focus({ preventScroll: true });
    next.setSelectionRange(index, index);
  }

  /** Moves the margin dots to the line at this height and remembers where it begins. */
  position(y: number) {
    const { lineHeight } = this;
    const top = Math.max(0, Math.floor(y / lineHeight) * lineHeight);
    this.moveDots(top + "px");
    this.syncAway(top);
    let low = 0;
    let high = Math.max(0, this.textLength - 1);
    const baseline = this.top + top;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if ((this.rects(mid, mid + 1)[0]?.bottom ?? NaN) < baseline) low = mid + 1;
      else high = mid;
    }
    this.point = low;
  }
  /** The dots belong to one line at a time: they fade on the line they leave and appear on the next. */
  private moveDots(top: string) {
    for (const dot of [this.dot, this.add]) {
      if (dot.style.top === top) continue;
      if (!stillness().matches && innerWidth > 650) {
        const seen = getComputedStyle(dot);
        if (+seen.opacity > 0.1 && seen.visibility !== "hidden") {
          const trace = dot.cloneNode(true) as HTMLElement;
          trace.removeAttribute("id");
          trace.removeAttribute("title");
          trace.className = "leaving";
          trace.tabIndex = -1;
          trace.ariaHidden = "true";
          const { left, width, height, color, font, lineHeight } = seen;
          Object.assign(trace.style, {
            left,
            right: "auto",
            width,
            height,
            minHeight: 0,
            color,
            font,
            lineHeight,
            textAlign: "center",
          });
          dot.after(trace);
          const gone = () => trace.remove();
          trace
            .animate(
              [
                { opacity: seen.opacity, scale: 1 },
                { opacity: 0, scale: 0.4 },
              ],
              { duration: 420, easing: "ease-out", fill: "forwards" },
            )
            .finished.then(gone, gone);
        }
        dot.animate([{ opacity: 0, scale: 0.3 }, { scale: 1 }], {
          duration: 520,
          easing: "cubic-bezier(.2,.7,.25,1)",
        });
      }
      dot.style.top = top;
    }
  }
  /** A line that already carries signs needs no dot. */
  syncAway(top = parseFloat(this.add.style.top) || 0) {
    const signs = this.page.querySelectorAll<HTMLElement>("#rail .symbol");
    this.away([...signs].some((el) => Math.abs(el.offsetTop - top) < this.lineHeight / 2));
  }
  away(on: boolean) {
    this.add.classList.toggle("away", on);
    this.add.inert = on;
  }
}

let still: MediaQueryList | undefined;
export const stillness = () => (still ??= matchMedia("(prefers-reduced-motion: reduce)"));
export const settle = "cubic-bezier(.2,.7,.2,1)";
