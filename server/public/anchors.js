// Fragment anchors in plain text. Classic script: defines globalThis.UrsaAnchors.
// Offsets are JavaScript string indices (UTF-16), the same as textarea selectionStart/End.
(function () {
  "use strict";
  const CONTEXT = 32;

  /** Anchor for text.slice(start, end): offsets plus quote and context for re-anchoring. */
  function makeAnchor(text, start, end) {
    return {
      start,
      end,
      quote: text.slice(start, end),
      prefix: text.slice(Math.max(0, start - CONTEXT), start),
      suffix: text.slice(end, end + CONTEXT),
    };
  }

  /** The single changed span between two texts: [from, oldTo) became [from, newTo). */
  function diffSpan(oldText, newText) {
    let from = 0;
    const max = Math.min(oldText.length, newText.length);
    while (from < max && oldText[from] === newText[from]) from++;
    let oldTo = oldText.length;
    let newTo = newText.length;
    while (oldTo > from && newTo > from && oldText[oldTo - 1] === newText[newTo - 1]) {
      oldTo--;
      newTo--;
    }
    return { from, oldTo, newTo };
  }

  /**
   * Moves anchors through one edit. Returns, per anchor, the new anchor or `removed: true`
   * when the whole passage was deleted. A partially edited passage shrinks or grows with it.
   */
  function rebase(oldText, newText, anchors) {
    const { from, oldTo, newTo } = diffSpan(oldText, newText);
    const shift = newTo - oldTo;
    return anchors.map((a) => {
      let { start, end } = a;
      if (end <= from && !(start === end && end === from)) {
        // before the edit: unchanged
      } else if (start >= oldTo) {
        start += shift;
        end += shift;
      } else if (start >= from && end <= oldTo) {
        return { ...a, removed: true };
      } else {
        if (start >= from) start = newTo;
        end = end > oldTo ? end + shift : newTo;
        if (end <= start) return { ...a, removed: true };
      }
      return { ...a, ...makeAnchor(newText, start, end) };
    });
  }

  /** Finds a passage again from its quote and context when offsets no longer match. */
  function reanchor(text, a) {
    if (text.slice(a.start, a.end) === a.quote) return { ...a, ...makeAnchor(text, a.start, a.end), found: "offset" };
    if (!a.quote) return null;
    const hits = [];
    for (let i = text.indexOf(a.quote); i !== -1; i = text.indexOf(a.quote, i + 1)) hits.push(i);
    if (!hits.length) return null;
    const score = (i) => {
      let s = 0;
      const pre = text.slice(Math.max(0, i - a.prefix.length), i);
      const suf = text.slice(i + a.quote.length, i + a.quote.length + a.suffix.length);
      for (let k = 1; k <= pre.length && pre.at(-k) === a.prefix.at(-k); k++) s++;
      for (let k = 0; k < suf.length && suf[k] === a.suffix[k]; k++) s++;
      return s * 1e6 - Math.abs(i - a.start);
    };
    const best = hits.sort((x, y) => score(y) - score(x))[0];
    return { ...a, ...makeAnchor(text, best, best + a.quote.length), found: "quote" };
  }

  /** Topic position follows the text the same way the prototype does it. */
  function rebasePos(oldText, newText, pos) {
    const { from, oldTo, newTo } = diffSpan(oldText, newText);
    if (pos >= oldTo) return pos + newTo - oldTo;
    if (pos > from) return from;
    return pos;
  }

  globalThis.UrsaAnchors = { makeAnchor, diffSpan, rebase, reanchor, rebasePos };
})();
