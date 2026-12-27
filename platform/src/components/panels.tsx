// Everything that opens in the one dialog of the page.
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { type Diary, useDiary } from "~/data/diary";
import { type Display, skyFor, skyNames } from "~/data/display";
import {
  type Comment,
  dreamKey,
  type Entry,
  type Note,
  type PhotoLayout,
  type Practice,
  practiceKey,
  quote,
  today,
} from "~/data/journal";
import { ambient, type AmbientKind } from "~/lib/ambient";
import { entriesToMarkdown, entriesToPrintHtml } from "~/lib/export";
import type { Shape } from "~/lib/glyphs";
import { type ParsedImportEntry, parseArchiveFile } from "~/lib/import";
import { labels, signs } from "~/lib/signs";
import { label, photoOptions, shortDated } from "~/lib/text";
import { Glyph } from "./marks";
import { Photograph } from "./words";

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function Dialog({ diary }: { diary: Diary }) {
  const { panel } = diary;
  return (
    <dialog
      id="thread"
      className={panel?.className}
      aria-label={panel?.title}
      ref={(node) => {
        diary.dialog = node;
      }}
      onClose={() => diary.closed()}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
          diary.close();
      }}
    >
      <header>
        {panel?.title}
        <button type="button" aria-label="Close" onClick={() => diary.close()}>
          ×
        </button>
      </header>
      {panel && <Body key={panel.serial}>{panel.body}</Body>}
    </dialog>
  );
}
const Body = ({ children }: { children: React.ReactNode }) => children;

export function openPrompt(
  diary: Diary,
  opts: {
    title: string;
    placeholder?: string;
    initial?: string;
    submitLabel?: string;
    validate?: (value: string) => string | null;
    onSubmit: (value: string) => void;
  },
) {
  diary.frame(opts.title, <PromptForm diary={diary} {...opts} />);
}
function PromptForm({
  diary,
  placeholder,
  initial = "",
  submitLabel = "Save",
  validate,
  onSubmit,
}: {
  diary: Diary;
  placeholder?: string;
  initial?: string;
  submitLabel?: string;
  validate?: (value: string) => string | null;
  onSubmit: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);
  const submit = (ev: React.FormEvent) => {
    ev.preventDefault();
    const err = validate?.(value) ?? null;
    if (err) {
      setError(err);
      return;
    }
    diary.close();
    onSubmit(value);
  };
  return (
    <form className="prompt-form" onSubmit={submit}>
      <input
        ref={inputRef}
        type="text"
        value={value}
        placeholder={placeholder}
        onChange={(ev) => {
          setValue(ev.target.value);
          if (error) setError(null);
        }}
      />
      {error && <small className="prompt-error">{error}</small>}
      <div className="post-row">
        <button type="button" onClick={() => diary.close()}>
          Cancel
        </button>
        <button type="submit" className="post-btn">
          {submitLabel}
        </button>
      </div>
    </form>
  );
}

// ---------- a passage ----------
export function openPassage(diary: Diary, e: Entry, n: Note, kind: string, edit?: Comment) {
  diary.hide();
  diary.frame(labels[kind]!, <Passage diary={diary} e={e} n={n} kind={kind} initialEdit={edit} />);
  diary.preview(n);
}
export function openPassageActions(diary: Diary, e: Entry, n: Note) {
  diary.hide();
  diary.frame(
    "Passage",
    <>
      <button
        type="button"
        onClick={() => {
          diary.close();
          openPassage(diary, e, n, "comment");
        }}
      >
        <Glyph shape="margin" />
        Comment{n.comments?.length ? ` · ${n.comments.length}` : ""}
      </button>
      <button
        type="button"
        onClick={() => {
          diary.close();
          openPassage(diary, e, n, "link");
        }}
      >
        <Glyph shape="connections" />
        Links{n.links?.length ? ` · ${n.links.length}` : ""}
      </button>
      <button
        type="button"
        onClick={() => {
          diary.close();
          openCollect(diary, e, n);
        }}
      >
        <Glyph shape="collect" />
        Collect
      </button>
      <button
        type="button"
        onClick={() => {
          diary.close();
          diary.jump(e, n);
          diary.inspect(n);
        }}
      >
        <Glyph shape="filters" />
        Edit marks
      </button>
    </>,
    "menu",
  );
  diary.preview(n);
}
export function openCommentActions(diary: Diary, e: Entry, n: Note, c: Comment) {
  diary.hide();
  diary.frame(
    "Comment",
    <>
      <button
        type="button"
        onClick={() => {
          diary.close();
          openPassage(diary, e, n, "comment", c);
        }}
      >
        <Glyph shape="margin" />
        Edit comment
      </button>
      <button
        type="button"
        onClick={() => {
          diary.close();
          openPassage(diary, e, n, "comment");
        }}
      >
        <Glyph shape="book" />
        Open discussion
      </button>
      <button
        type="button"
        className="delete"
        onClick={() => {
          if (!confirm("Delete this comment?")) return;
          diary.deleteComment(e, n, c);
          diary.close();
        }}
      >
        <Glyph shape="remove" />
        Delete comment
      </button>
    </>,
    "menu",
  );
  diary.preview(n);
}
function Passage({
  diary,
  e,
  n,
  kind,
  initialEdit,
}: {
  diary: Diary;
  e: Entry;
  n: Note;
  kind: string;
  initialEdit?: Comment;
}) {
  useDiary(diary);
  const input = useRef<HTMLTextAreaElement>(null);
  const editBox = useRef<HTMLTextAreaElement>(null);
  const [editing, setEditing] = useState<Comment | null>(initialEdit ?? null);
  const [draft, setDraft] = useState(initialEdit?.text ?? "");
  useLayoutEffect(() => {
    if (editing && editBox.current) {
      editBox.current.focus();
      editBox.current.scrollIntoView({ block: "nearest" });
      return;
    }
    if (kind !== "comment") return;
    input.current!.focus();
    input.current!.scrollIntoView({ block: "nearest" });
  }, [kind, editing]);
  const entries = diary.entries;
  return (
    <>
      <blockquote>{quote(e, n)}</blockquote>
      <button type="button" className="continue" onClick={() => diary.continueFrom(e, n)}>
        ＋ Continue writing
      </button>
      <small>New entry linked to this passage</small>
      {signs[kind] && (
        <button
          type="button"
          onClick={() => {
            diary.close();
            diary.inspect(n);
          }}
        >
          Edit marks
        </button>
      )}
      <details open={kind === "link"}>
        <summary>Links · {n.links?.length || 0}</summary>
        {n.links?.map((id) => {
          const dest = entries.find((x) => x.id === id);
          return (
            dest && (
              <button type="button" key={id} className="link" onClick={() => diary.jump(dest)}>
                {label(dest)}
              </button>
            )
          );
        })}
        <details>
          <summary>Link existing entry</summary>
          {entries
            .filter((x) => x !== e && !n.links?.includes(x.id))
            .map((dest) => (
              <button
                type="button"
                key={dest.id}
                className="link"
                onClick={() => diary.link(e, n, dest)}
              >
                {label(dest)}
              </button>
            ))}
        </details>
      </details>
      {n.comments?.map((c, i) => (
        <div key={c.id ?? i} className="comment-item">
          <div className="comment-head">
            <time>{shortDated(c.date)}</time>
            {editing !== c && (
              <span className="comment-actions">
                <button
                  type="button"
                  onClick={() => {
                    setEditing(c);
                    setDraft(c.text);
                  }}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="delete"
                  onClick={() => {
                    if (confirm("Delete this comment?")) diary.deleteComment(e, n, c);
                  }}
                >
                  Delete
                </button>
              </span>
            )}
          </div>
          {editing === c ? (
            <div className="comment-edit">
              <textarea ref={editBox} value={draft} onChange={(ev) => setDraft(ev.target.value)} />
              <div className="post-row">
                <button type="button" onClick={() => setEditing(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="post-btn"
                  onClick={() => {
                    diary.editComment(e, n, c, draft);
                    setEditing(null);
                  }}
                >
                  Save
                </button>
              </div>
            </div>
          ) : (
            <p>{c.text}</p>
          )}
        </div>
      ))}
      <textarea ref={input} placeholder="Add a comment…" />
      <div className="post-row">
        <button
          type="button"
          className="post-btn"
          onClick={() => diary.comment(e, n, input.current!.value)}
        >
          Add comment
        </button>
      </div>
    </>
  );
}

export function openOverflow(diary: Diary, items: { note: Note; kind: string }[]) {
  const { data } = diary;
  diary.frame(
    "Marks on this line",
    items.map(({ note, kind }, i) => (
      <button type="button" key={i} onClick={() => openPassage(diary, data, note, kind)}>
        {labels[kind]} · {quote(data, note)}
      </button>
    )),
  );
}

export function openFormat(diary: Diary, note: Note) {
  const { data, surface } = diary;
  const { rich } = surface;
  // The palette may belong to a paragraph or an earlier mark, while the caret stands elsewhere.
  if (rich) surface.select(note.start, note.end);
  diary.hide();
  /** The passage keeps its palette, so bold can be followed by italic or a sign. */
  const again = () => {
    const [rect] = surface.rects(note.start, note.end);
    if (rect) diary.mark({ start: note.start, end: note.end }, rect);
  };
  const set = (values: Partial<Note>) => {
    Object.assign(note, values);
    diary.commit(data, note);
    diary.close();
  };
  diary.frame(
    "Format",
    <>
      {(
        [
          ["bold", "bold", () => rich?.chain().focus().toggleBold().run()],
          ["italic", "italic", () => rich?.chain().focus().toggleItalic().run()],
          ["blockquote", "quote", () => rich?.chain().focus().toggleBlockquote().run()],
        ] as const
      ).map(([key, name, cmd]) => (
        <button
          type="button"
          key={key}
          onClick={() => {
            if (rich) {
              cmd();
              diary.close();
              again();
            } else set({ [key]: !note[key] });
          }}
        >
          {((rich ? rich.isActive(key) : note[key]) ? "✓ " : "") + name}
        </button>
      ))}
      {rich && (
        <button
          type="button"
          onClick={() => {
            rich.chain().focus().toggleHeading({ level: 2 }).run();
            diary.close();
            again();
          }}
        >
          {(rich.isActive("heading") ? "✓ " : "") + "heading"}
        </button>
      )}
      <button
        type="button"
        onClick={() => {
          const currentUrl = rich
            ? (rich.getAttributes("link").href as string | undefined)
            : note.url;
          openPrompt(diary, {
            title: "Web link",
            placeholder: "https://",
            initial: currentUrl || "https://",
            submitLabel: "Save link",
            validate: (v) =>
              v.trim() && !/^https?:\/\/[^ ]+$/i.test(v.trim())
                ? "Use an http or https address"
                : null,
            onSubmit: (raw) => {
              const url = raw.trim();
              if (rich) {
                if (url) rich.chain().focus().setLink({ href: url }).run();
                else rich.chain().focus().unsetLink().run();
              } else set({ url });
            },
          });
        }}
      >
        Web link
      </button>
      {note.url && <External url={note.url} />}
      {["• ", "1. "].map((prefix) => (
        <button
          type="button"
          key={prefix}
          onClick={() => {
            diary.close();
            diary.list(note, prefix);
            if (rich) again();
          }}
        >
          {prefix}List
        </button>
      ))}
      <button type="button" onClick={() => openCollect(diary, data, note)}>
        Collect
      </button>
    </>,
  );
}
export const External = ({ url }: { url: string }) => (
  <a href={url} target="_blank" rel="noopener noreferrer">
    {url}
  </a>
);

export function openLightbox(diary: Diary, e: Entry, photoId?: string) {
  const savedY = scrollY;
  const photos = e.photos.length
    ? e.photos
    : e.photo
      ? [{ id: e.photoId || "0", url: e.photo, layout: e.photoLayout }]
      : [];
  if (!photos.length) return;
  const start = Math.max(
    0,
    photos.findIndex((p) => p.id === photoId),
  );
  diary.frame(
    photos.length > 1 ? `Photo · ${start + 1} / ${photos.length}` : "Photo",
    <Lightbox
      diary={diary}
      e={e}
      photos={photos}
      initial={start}
      onDone={() => requestAnimationFrame(() => scrollTo(0, savedY))}
    />,
    "lightbox",
  );
}
function Lightbox({
  diary,
  e,
  photos,
  initial,
  onDone,
}: {
  diary: Diary;
  e: Entry;
  photos: { id: string; url: string }[];
  initial: number;
  onDone: () => void;
}) {
  const [index, setIndex] = useState(initial);
  const current = photos[index] ?? photos[0]!;
  useLayoutEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (photos.length <= 1) return;
      if (ev.key === "ArrowLeft") setIndex((i) => (i - 1 + photos.length) % photos.length);
      if (ev.key === "ArrowRight") setIndex((i) => (i + 1) % photos.length);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      onDone();
    };
  }, [photos.length, onDone]);
  return (
    <div className="lightbox-body">
      <img src={current.url} alt="Journal photo full size" className="lightbox-img" />
      <div className="lightbox-bar">
        {photos.length > 1 && (
          <>
            <button
              type="button"
              aria-label="Previous photo"
              onClick={() => setIndex((i) => (i - 1 + photos.length) % photos.length)}
            >
              ‹
            </button>
            <span>
              {index + 1} / {photos.length}
            </span>
            <button
              type="button"
              aria-label="Next photo"
              onClick={() => setIndex((i) => (i + 1) % photos.length)}
            >
              ›
            </button>
          </>
        )}
        {!diary.browsing && diary.data === e && (
          <button
            type="button"
            onClick={() => {
              diary.close();
              openPhoto(diary, current.id);
            }}
          >
            Layout
          </button>
        )}
      </div>
    </div>
  );
}

// ---------- the photograph ----------
export function openPhoto(
  diary: Diary,
  photoId = diary.data.photos[0]?.id ?? diary.data.photoId ?? "",
) {
  diary.frame("Photo", <Photo diary={diary} e={diary.data} photoId={photoId} />);
}
function Photo({ diary, e, photoId }: { diary: Diary; e: Entry; photoId: string }) {
  useDiary(diary);
  const item = e.photos.find((x) => x.id === photoId) ?? e.photos[0];
  const isLead = !e.photos.length || e.photos[0]?.id === item?.id;
  const p = photoOptions(e, item ? item.layout : e.photoLayout);
  const change = (values: Partial<PhotoLayout>) =>
    diary.updatePhotoLayout(e, item?.id ?? photoId, { ...p, ...values });
  function options<K extends keyof PhotoLayout>(
    title: string,
    key: K,
    values: [string, PhotoLayout[K]][],
  ) {
    return (
      <div>
        <time>{title}</time>
        {values.map(([name, value]) => (
          <button
            type="button"
            key={name}
            aria-pressed={p[key] === value}
            onClick={() =>
              change(
                value === "attached" && p.placement !== "attached"
                  ? { placement: "attached", size: "small" }
                  : { [key]: value },
              )
            }
          >
            {name}
          </button>
        ))}
      </div>
    );
  }
  let pos = 0;
  const paragraphs = e.text.split("\n").map((line, i) => {
    const at = pos;
    pos += line.length + 1;
    return { at, i, line: line.trim() };
  });
  const placements: [string, PhotoLayout["placement"]][] = isLead
    ? [
        ["In text", "inline"],
        ["Above text", "above"],
        ["Attached", "attached"],
      ]
    : [
        ["Above text", "above"],
        ["Attached", "attached"],
      ];
  return (
    <>
      {options("Placement", "placement", placements)}
      {isLead && p.placement === "inline" && (
        <select
          aria-label="After paragraph"
          value={p.anchor}
          onChange={(ev) => change({ anchor: Number(ev.target.value) })}
        >
          {paragraphs
            .filter(({ at, line }) => line || !e.text || at === p.anchor)
            .map(({ at, i, line }) => (
              <option key={at} value={at}>
                After {i + 1} · {line.slice(0, 40) || "Blank line"}
              </option>
            ))}
        </select>
      )}
      {options("Size", "size", [
        ["Small", "small"],
        ["Medium", "medium"],
        ["Full width", "full"],
      ])}
      {options("Frame", "crop", [
        ["Fit", false],
        ["Crop", true],
      ])}
      {(item || e.photo) && (
        <button
          type="button"
          className="photo-preview-btn"
          aria-label="View full size"
          onClick={() => openLightbox(diary, e, item?.id ?? photoId)}
        >
          <Photograph e={e} photo={item} />
        </button>
      )}
      {(item || e.photo) && (
        <button type="button" onClick={() => openLightbox(diary, e, item?.id ?? photoId)}>
          Full size
        </button>
      )}
      <button
        type="button"
        onClick={() => {
          diary.close();
          document.querySelector("#entryPhoto")?.scrollIntoView({ block: "nearest" });
        }}
      >
        Done
      </button>
      <button
        type="button"
        onClick={() => {
          diary.close();
          diary.removePhoto(e, item?.id ?? photoId);
        }}
      >
        Remove photo
      </button>
    </>
  );
}

// ---------- the entry ----------
/** What is done to an entry after the moment is caught waits here, with its name. */
export function openMore(diary: Diary) {
  const e = diary.data;
  const item = (name: string, shape: Shape, fn: () => void, on?: boolean, className?: string) => (
    <button
      type="button"
      className={className}
      aria-pressed={on}
      onClick={() => {
        diary.close();
        fn();
      }}
    >
      <Glyph shape={shape} />
      {name}
      {on && (
        <span>
          <Glyph shape="check" />
        </span>
      )}
    </button>
  );
  diary.frame(
    "Entry",
    <>
      {item(e.title ? "Edit title" : "Add title", "title", () => {
        openPrompt(diary, {
          title: e.title ? "Edit title" : "Add title",
          placeholder: "Entry title…",
          initial: e.title || "",
          submitLabel: "Save",
          onSubmit: (title) => diary.change({ title: title.trim() }, e),
        });
      })}
      {item("Bookmark", "keep", () => diary.change({ keep: !e.keep }, e), !!e.keep)}
      {item("Practice", "book", () => openPracticePicker(diary, e), !!e.practice)}
      {diary.known && (
        <>
          {item("Collect", "collect", () => openCollect(diary, e))}
          {item("Connections", "connections", () =>
            diary.openConnections([e, ...diary.journal.neighbors(e)], diary.here(), e),
          )}
          {item("Delete", "remove", () => openDelete(diary, e), undefined, "delete")}
        </>
      )}
    </>,
    "menu",
  );
}

function openDelete(diary: Diary, e: Entry) {
  const sum = (notes: Note[], of: (n: Note) => number) => notes.reduce((s, n) => s + of(n), 0);
  const comments = sum(e.notes, (n) => n.comments?.length || 0);
  const links =
    sum(e.notes, (n) => n.links?.length || 0) +
    sum(
      diary.entries.filter((x) => x !== e).flatMap((x) => x.notes),
      (n) => (n.links?.includes(e.id) ? 1 : 0),
    );
  const details = [
    e.notes.length && count(e.notes.length, "mark"),
    comments && count(comments, "comment"),
    links && count(links, "link"),
    e.photos.length && (e.photos.length === 1 ? "photo" : count(e.photos.length, "photo")),
  ].filter(Boolean);
  diary.frame(
    "Delete entry",
    <>
      <p>{label(e)}</p>
      {details.length > 0 && <small>Also removes: {details.join(", ")}.</small>}
      <button
        type="button"
        onClick={() => {
          diary.close();
          diary.removeEntry(e);
        }}
      >
        Delete entry
      </button>
      <button type="button" onClick={() => diary.close()}>
        Cancel
      </button>
    </>,
  );
}
// ---------- keeping the text safe ----------
export function openConflict(diary: Diary) {
  const [h] = diary.store.conflicts();
  if (!h) return;
  const version = (v: any) => <p>{v?.text ?? JSON.stringify(v)}</p>;
  diary.frame(
    "Choose a version · " + h.type,
    <>
      {version(h.mine)}
      <button type="button" onClick={() => void diary.resolve("mine")}>
        Keep this device
      </button>
      {version(h.server)}
      <button type="button" onClick={() => void diary.resolve("theirs")}>
        Use server version
      </button>
      {h.type === "entry" && (
        <button type="button" onClick={() => void diary.resolve("join")}>
          Join both versions
        </button>
      )}
    </>,
  );
}
export function openUnsaved(diary: Diary) {
  diary.frame("Unsaved · Copy before closing", <Unsaved text={diary.store.unsavedText()} />);
}
function Unsaved({ text }: { text: string }) {
  const area = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => area.current!.select(), []);
  return (
    <>
      <textarea ref={area} defaultValue={text} />
      <button
        type="button"
        onClick={() => {
          area.current!.select();
          document.execCommand("copy");
        }}
      >
        Copy all
      </button>
    </>
  );
}

// ---------- appearance ----------
/** Room for the date as a headline. Matches the media query in journal-devices.css. */
export const roomy = () => innerWidth > 650 && innerHeight > 520;
/** A size or width chosen under Aa always wins. */
export const textSize = (d: Display) => d.size || (innerWidth >= 768 ? 20 : 18);
export const sheetWidth = (d: Display) => d.width || (innerWidth >= 1000 ? 1120 : 950);

export function openAppearance(diary: Diary) {
  diary.frame("Appearance", <Appearance diary={diary} />, "appearance");
}
/** Stays open, so that choices can be compared on the page behind it. */
function Appearance({ diary }: { diary: Diary }) {
  useDiary(diary);
  const { display: d, frosted } = diary;
  function setting<T>(
    title: string,
    now: T,
    values: [string | number, T][],
    choose: (v: T) => void,
  ) {
    return (
      <p>
        <span>{title} </span>
        {values.map(([name, value]) => (
          <button
            type="button"
            key={name}
            aria-pressed={now === value}
            onClick={() => choose(value)}
          >
            {name}
          </button>
        ))}
      </p>
    );
  }
  const same = (values: number[]) => values.map((v) => [v, v] as [number, number]);
  return (
    <>
      {setting(
        "Theme",
        d.cloud ? "cloud" : d.frost ? "frost" : "basic",
        [
          ["Basic", "basic"],
          ["Frosted Light", "frost"],
          ["Cloud", "cloud"],
        ],
        (v) =>
          diary.show({
            cloud: v === "cloud",
            frost: v === "frost",
            frostNight: d.frostNight ?? true,
          }),
      )}
      {frosted &&
        roomy() &&
        setting<NonNullable<Display["header"]>>(
          "Header",
          d.header ?? "date",
          [
            ["Date", "date"],
            ["Week", "week"],
            ["Days", "days"],
          ],
          (header) => diary.show({ header }),
        )}
      {setting("Width", sheetWidth(d), same([760, 950, 1120]), (width) => diary.show({ width }))}
      {setting("Text", textSize(d), same([16, 18, 20, 22]), (size) => diary.show({ size }))}
      {roomy() &&
        setting<NonNullable<Display["marginStyle"]>>(
          "Margin",
          d.marginStyle ?? "side",
          [
            ["Side", "side"],
            ["Compact", "compact"],
            ["Cards", "cards"],
            ["Below", "below"],
          ],
          (marginStyle) => diary.show({ marginStyle }),
        )}
      {d.cloud ? (
        <Skies diary={diary} />
      ) : (
        setting(
          "Background",
          !!(frosted ? d.frostPlain : d.plain),
          [
            [frosted ? "Lake" : "Paper", false],
            ["Plain", true],
          ],
          (v) => diary.show(frosted ? { frostPlain: v } : { plain: v }),
        )
      )}
      <div className="session-row">
        {diary.store.localOnly ? (
          <LocalBackupButtons diary={diary} />
        ) : (
          <button type="button" onClick={() => openMcpAccess(diary)}>
            Agent access (MCP)
          </button>
        )}
        <button type="button" onClick={() => openImport(diary)}>
          Import archive
        </button>
        <button type="button" onClick={() => openExport(diary)}>
          Export / Print
        </button>
        {!diary.store.localOnly && (
          <button
            type="button"
            onClick={async () => {
              if (!confirm("Sign out on all devices?")) return;
              await fetch("/logout-all", { method: "POST", headers: { "X-Journal-Client": "1" } });
              location.replace("/login");
            }}
          >
            Sign out everywhere
          </button>
        )}
      </div>
      {diary.store.localOnly && (
        <small className="local-note">
          Stored only on this device. Install to Home Screen and keep occasional backups.
        </small>
      )}
    </>
  );
}
function LocalBackupButtons({ diary }: { diary: Diary }) {
  const [note, setNote] = useState("");
  const download = async () => {
    if (!diary.store.localOnly) return;
    setNote("Preparing backup…");
    const json = await diary.store.exportBackup();
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ursa-journal-backup-${today()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setNote("Backup downloaded.");
  };
  const restore = async (file: File | undefined) => {
    if (!file || !diary.store.localOnly) return;
    if (!confirm("Replace this device's diary with the selected backup?")) return;
    try {
      const text = await file.text();
      const res = await diary.store.importBackup(text);
      setNote(`Restored ${res.entries} entries and ${res.photos} photos.`);
    } catch {
      setNote("Could not read that backup file.");
    }
  };
  return (
    <>
      <button type="button" onClick={() => void download()}>
        Download backup
      </button>
      <label className="import-pick inline-pick">
        <span>Restore backup</span>
        <input
          type="file"
          accept=".json,application/json"
          onChange={(ev) => void restore(ev.target.files?.[0])}
        />
      </label>
      {note && <small className="local-note">{note}</small>}
    </>
  );
}
// ---------- sound ----------
const sounds: [AmbientKind, string, Shape][] = [
  ["off", "Off", "mute"],
  ["rain", "Rain", "rain"],
  ["wind", "Wind", "wind"],
  ["warmth", "Warmth", "warmth"],
];
export const useSound = () =>
  useSyncExternalStore(
    ambient.subscribe,
    () => ambient.current,
    () => ambient.current,
  );

export function openSound(diary: Diary) {
  diary.frame("Sound", <Sound />, "sound");
}
function Sound() {
  const kind = useSound();
  const [vol, setVol] = useState(Math.round(ambient.volume * 100));
  return (
    <>
      <div className="sounds">
        {sounds.map(([value, name, shape]) => (
          <button
            type="button"
            key={value}
            aria-pressed={kind === value}
            onClick={() => ambient.play(value)}
          >
            <i>
              <Glyph shape={shape} />
            </i>
            {name}
          </button>
        ))}
      </div>
      <label className="volume">
        <Glyph shape="sound" />
        <input
          type="range"
          min={5}
          max={100}
          value={vol}
          aria-label="Sound volume"
          disabled={kind === "off"}
          onChange={(ev) => {
            const v = Number(ev.target.value);
            setVol(v);
            ambient.setVolume(v / 100);
          }}
        />
        <Glyph shape="sounding" />
      </label>
    </>
  );
}

export function openRhythm(diary: Diary) {
  diary.frame("Writing rhythm", <Rhythm diary={diary} />);
}
function Rhythm({ diary }: { diary: Diary }) {
  const years = [...new Set(diary.entries.map((e) => e.date.slice(0, 4)))].sort((a, b) =>
    b.localeCompare(a),
  );
  const [year, setYear] = useState(years[0] ?? today().slice(0, 4));
  const rows = diary.entries.filter((e) => e.date.startsWith(year) && !diary.leftOut(e));
  const months = Array.from({ length: 12 }, (_, idx) => {
    const ym = `${year}-${String(idx + 1).padStart(2, "0")}`;
    const label = new Date(Number(year), idx, 1).toLocaleDateString("en-GB", { month: "short" });
    return { ym, label, count: rows.filter((e) => e.date.startsWith(ym)).length };
  });
  const maxMonth = Math.max(1, ...months.map((m) => m.count));
  const words = rows.reduce(
    (s, e) => s + (e.text.trim() ? e.text.trim().split(/\s+/).length : 0),
    0,
  );
  const dreams = rows.filter((e) => e.dream).length;
  const comments = rows.reduce(
    (s, e) => s + e.notes.reduce((n, x) => n + (x.comments?.length || 0), 0),
    0,
  );
  const topicCounts = new Map<string, number>();
  for (const e of rows)
    for (const t of e.tags) topicCounts.set(t.name, (topicCounts.get(t.name) ?? 0) + 1);
  const topTopics = [...topicCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);

  return (
    <div className="rhythm-panel">
      {years.length > 1 && (
        <div className="rhythm-years">
          {years.map((y) => (
            <button type="button" key={y} aria-pressed={y === year} onClick={() => setYear(y)}>
              {y}
            </button>
          ))}
        </div>
      )}
      <div className="rhythm-stats">
        <div>
          <strong>{rows.length}</strong>
          <small>entries</small>
        </div>
        <div>
          <strong>{words.toLocaleString("en-GB")}</strong>
          <small>words</small>
        </div>
        <div>
          <strong>{dreams}</strong>
          <small>dreams</small>
        </div>
        <div>
          <strong>{comments}</strong>
          <small>margin notes</small>
        </div>
      </div>
      <div className="rhythm-bars" aria-label="Entries by month">
        {months.map((m, idx) => (
          <button
            type="button"
            key={m.ym}
            className="rhythm-col"
            title={`${m.label} ${year}: ${m.count}`}
            onClick={() => {
              diary.close();
              diary.period = m.ym;
              diary.overview = false;
              diary.feed();
            }}
          >
            <span
              className="rhythm-bar"
              style={
                {
                  "--i": idx,
                  height: `${m.count ? Math.max(12, Math.round((m.count / maxMonth) * 100)) : 4}%`,
                  opacity: m.count ? 1 : 0.2,
                } as React.CSSProperties
              }
            />
            <small>{m.label.slice(0, 1)}</small>
          </button>
        ))}
      </div>
      {topTopics.length > 0 && (
        <div className="rhythm-topics">
          <small>Most visited topics</small>
          <div>
            {topTopics.map(([name, cnt]) => (
              <button
                type="button"
                key={name}
                onClick={() => {
                  diary.close();
                  diary.topic(name, false);
                }}
              >
                {name} · {cnt}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Skies({ diary }: { diary: Diary }) {
  const { display: d } = diary;
  const [azimuth, turn] = useState(d.azimuth ?? 68);
  const toggle = (name: string, key: "skyMemory" | "windowLight") => (
    <label className="sky-option">
      {name}
      <input
        type="checkbox"
        checked={d[key] === true}
        onChange={(e) => diary.show({ [key]: e.target.checked })}
      />
    </label>
  );
  return (
    <>
      <div className="sky-options">
        {Object.entries(skyNames).map(([key, name]) => (
          <button
            type="button"
            key={key}
            data-sky={key}
            aria-pressed={key === diary.sky}
            onClick={() => diary.chooseSky(key)}
          >
            {name}
          </button>
        ))}
      </div>
      {toggle("Memory Sky · this device", "skyMemory")}
      {toggle("Window light", "windowLight")}
      <input
        type="range"
        min={-100}
        max={100}
        value={azimuth}
        aria-label="Light direction"
        disabled={d.windowLight !== true}
        onChange={(e) => {
          turn(Number(e.target.value));
          diary.show({ azimuth: Number(e.target.value) });
        }}
      />
    </>
  );
}

// ---------- agent access (MCP) ----------
type McpTokenRow = {
  id: string;
  label: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
};
type McpReadRow = {
  id: string;
  tokenId: string;
  tokenLabel: string;
  tool: string;
  summary: string;
  createdAt: string;
};

export function openMcpAccess(diary: Diary) {
  diary.frame("Agent access (MCP)", <McpAccess />);
}

export function openImport(diary: Diary) {
  diary.frame("Import archive", <ArchiveImport diary={diary} />);
}

export function openExport(diary: Diary) {
  diary.frame("Export & Print", <ExportDialog diary={diary} />);
}
function ExportDialog({ diary }: { diary: Diary }) {
  const years = [...new Set(diary.entries.map((e) => e.date.slice(0, 4)))].sort((a, b) =>
    b.localeCompare(a),
  );
  const [scope, setScope] = useState<string>("all");
  const filtered =
    scope === "all"
      ? diary.entries
      : scope === "current"
        ? diary.entries.filter(diary.matches)
        : diary.entries.filter((e) => e.date.startsWith(scope));
  const heading =
    scope === "all"
      ? "Ursa Journal"
      : scope === "current"
        ? "Ursa Journal · Filtered"
        : `Ursa Journal · ${scope}`;

  const downloadMd = () => {
    const md = entriesToMarkdown(filtered, heading);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ursa-journal-${scope}-${today()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const printPdf = () => {
    const html = entriesToPrintHtml(filtered, heading);
    const win = window.open("", "_blank");
    if (!win) return;
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 250);
  };

  return (
    <div className="mcp-panel">
      <small>Export entries as Markdown (for Obsidian or archive) or print / save as PDF.</small>
      <select aria-label="Export scope" value={scope} onChange={(ev) => setScope(ev.target.value)}>
        <option value="all">All entries ({diary.entries.length})</option>
        <option value="current">
          Current feed filter ({diary.entries.filter(diary.matches).length})
        </option>
        {years.map((y) => (
          <option key={y} value={y}>
            Year {y} ({diary.entries.filter((e) => e.date.startsWith(y)).length})
          </option>
        ))}
      </select>
      <div className="post-row">
        <button type="button" disabled={!filtered.length} onClick={downloadMd}>
          Download Markdown (.md)
        </button>
        <button type="button" className="post-btn" disabled={!filtered.length} onClick={printPdf}>
          Print / Save PDF
        </button>
      </div>
    </div>
  );
}
function ArchiveImport({ diary }: { diary: Diary }) {
  const [sourceLabel, setSourceLabel] = useState("Obsidian");
  const [parsed, setParsed] = useState<ParsedImportEntry[]>([]);
  const [result, setResult] = useState<{ added: number; skipped: number } | null>(null);
  const [reading, setReading] = useState(false);

  const existingHashes = new Set(
    diary.entries
      .map((e) => e.meta?.importHash)
      .filter((h): h is string => typeof h === "string" && h.length > 0),
  );
  const newCount = parsed.filter((p) => !existingHashes.has(p.hash)).length;
  const dupCount = parsed.length - newCount;

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setReading(true);
    setResult(null);
    try {
      const items: ParsedImportEntry[] = [];
      for (const file of [...files]) {
        if (!/\.(md|markdown|txt)$/i.test(file.name)) continue;
        const text = await file.text();
        const fallback = new Date(file.lastModified || Date.now()).toLocaleDateString("sv-SE");
        const entry = parseArchiveFile(file.webkitRelativePath || file.name, text, fallback);
        if (entry) items.push(entry);
      }
      items.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
      setParsed(items);
    } finally {
      setReading(false);
    }
  };

  return (
    <div className="mcp-panel">
      <small>Import Markdown (.md) or text (.txt) files from Obsidian or a paper diary</small>
      <input
        type="text"
        aria-label="Source label"
        placeholder="Source label (e.g. Obsidian, Paper diary)…"
        value={sourceLabel}
        onChange={(ev) => setSourceLabel(ev.target.value)}
      />
      <label className="import-pick">
        <span>Choose files (.md, .txt)</span>
        <input
          type="file"
          multiple
          accept=".md,.markdown,.txt,text/markdown,text/plain"
          onChange={(ev) => void onFiles(ev.target.files)}
        />
      </label>
      <label className="import-pick">
        <span>Choose folder (Obsidian vault)</span>
        <input
          type="file"
          multiple
          webkitdirectory=""
          onChange={(ev) => void onFiles(ev.target.files)}
        />
      </label>
      {reading && <p>Reading files…</p>}
      {!reading && parsed.length > 0 && (
        <>
          <p>
            Found <strong>{parsed.length}</strong> entries: <strong>{newCount}</strong> new
            {dupCount > 0 ? `, ${dupCount} already imported (will skip)` : ""}.
          </p>
          <div className="import-preview">
            {parsed.slice(0, 4).map((p) => (
              <div key={p.hash} className="mcp-read">
                <time>{p.date}</time>
                <span>{p.title || p.text.slice(0, 50)}</span>
              </div>
            ))}
          </div>
          <div className="post-row">
            <button
              type="button"
              className="post-btn"
              disabled={!newCount}
              onClick={() => {
                const res = diary.importEntries(parsed, sourceLabel);
                setResult(res);
              }}
            >
              Import {newCount} {newCount === 1 ? "entry" : "entries"}
            </button>
          </div>
        </>
      )}
      {result && (
        <p>
          Imported <strong>{result.added}</strong> {result.added === 1 ? "entry" : "entries"}
          {result.skipped > 0 ? ` · ${result.skipped} skipped` : ""}.
        </p>
      )}
    </div>
  );
}
function McpAccess() {
  const [tokens, setTokens] = useState<McpTokenRow[]>([]);
  const [reads, setReads] = useState<McpReadRow[]>([]);
  const [labelText, setLabelText] = useState("");
  const [fresh, setFresh] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);
  const endpoint = `${location.origin}/mcp`;

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/mcp/tokens");
      if (!res.ok) return;
      const data = (await res.json()) as { tokens: McpTokenRow[]; reads: McpReadRow[] };
      setTokens(data.tokens);
      setReads(data.reads);
    } finally {
      setLoading(false);
    }
  };
  useLayoutEffect(() => {
    void load();
  }, []);

  const create = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const res = await fetch("/api/mcp/tokens", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Journal-Client": "1" },
      body: JSON.stringify({ label: labelText }),
    });
    if (!res.ok) return;
    const created = (await res.json()) as { token: string };
    setFresh(created.token);
    setCopied(false);
    setLabelText("");
    void load();
  };

  const revoke = async (id: string, name: string) => {
    if (!confirm(`Revoke token “${name}”?`)) return;
    await fetch(`/api/mcp/tokens/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { "X-Journal-Client": "1" },
    });
    void load();
  };

  const fmtTime = (iso: string) =>
    new Date(iso).toLocaleString("en-GB", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });

  return (
    <div className="mcp-panel">
      <small>Read-only MCP endpoint</small>
      <code className="mcp-url">{endpoint}</code>
      <form className="mcp-form" onSubmit={(ev) => void create(ev)}>
        <input
          aria-label="Token name"
          placeholder="Agent name (e.g. Claude, T3 Code)…"
          value={labelText}
          onChange={(ev) => setLabelText(ev.target.value)}
        />
        <div className="post-row">
          <button type="submit" className="post-btn">
            Create read-only token
          </button>
        </div>
      </form>
      {fresh && (
        <div className="mcp-secret">
          <small>Shown once — copy and store in your agent settings:</small>
          <code>{fresh}</code>
          <div className="post-row">
            <button
              type="button"
              className="post-btn"
              onClick={() => {
                void navigator.clipboard?.writeText(fresh);
                setCopied(true);
              }}
            >
              {copied ? "Copied" : "Copy token"}
            </button>
          </div>
        </div>
      )}
      <hr />
      <small>Tokens</small>
      {loading && <p>Loading…</p>}
      {!loading && !tokens.length && <p>No agent tokens yet.</p>}
      {tokens.map((tok) => (
        <div key={tok.id} className="mcp-row">
          <div>
            <strong>{tok.label}</strong>
            <time>
              {tok.revokedAt
                ? `Revoked ${fmtTime(tok.revokedAt)}`
                : tok.lastUsedAt
                  ? `Used ${fmtTime(tok.lastUsedAt)}`
                  : `Created ${fmtTime(tok.createdAt)}`}
            </time>
          </div>
          {!tok.revokedAt && (
            <button type="button" className="delete" onClick={() => void revoke(tok.id, tok.label)}>
              Revoke
            </button>
          )}
        </div>
      ))}
      <hr />
      <small>Recent reads</small>
      {!loading && !reads.length && <p>No reads recorded yet.</p>}
      {reads.map((r) => (
        <div key={r.id} className="mcp-read">
          <time>
            {fmtTime(r.createdAt)} · {r.tokenLabel}
          </time>
          <span>
            {r.tool} ({r.summary})
          </span>
        </div>
      ))}
    </div>
  );
}

// ---------- reading dialogs ----------
export function openCalendar(diary: Diary, day: string, fromHeader = false) {
  diary.frame("Calendar", <Calendar diary={diary} day={day} fromHeader={fromHeader} />);
}
function Calendar({ diary, day, fromHeader }: { diary: Diary; day: string; fromHeader: boolean }) {
  const [value, setValue] = useState(day);
  const open = (next: string) => {
    diary.close();
    if (fromHeader) diary.day(next);
    else {
      diary.period = next;
      diary.overview = false;
      diary.feed();
    }
  };
  return (
    <>
      <input
        type="date"
        aria-label="Date"
        value={value}
        onChange={(ev) => setValue(ev.target.value)}
      />
      <button type="button" onClick={() => value && open(value)}>
        Day
      </button>
      <button
        type="button"
        onClick={() => {
          if (!value) return;
          const date = new Date(value);
          date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
          const first = date.toISOString().slice(0, 10);
          date.setUTCDate(date.getUTCDate() + 6);
          open(first + "/" + date.toISOString().slice(0, 10));
        }}
      >
        Week
      </button>
      <button type="button" onClick={() => open(today())}>
        Today
      </button>
      <MonthGrid diary={diary} value={value} onChange={setValue} onOpen={open} />
    </>
  );
}
function MonthGrid({
  diary,
  value,
  onChange,
  onOpen,
}: {
  diary: Diary;
  value: string;
  onChange: (next: string) => void;
  onOpen: (day: string) => void;
}) {
  const [yearMode, setYearMode] = useState(false);
  const days = new Map<string, Entry>();
  const monthCounts = new Map<string, number>();
  for (const e of diary.entries) {
    if (diary.leftOut(e)) continue;
    if (!days.has(e.date)) days.set(e.date, e);
    const ym = e.date.slice(0, 7);
    monthCounts.set(ym, (monthCounts.get(ym) ?? 0) + 1);
  }
  const date = new Date((value || today()) + "T12:00");
  date.setDate(1);
  const year = date.getFullYear();
  const move = (amount: number) => {
    const next = new Date(date);
    if (yearMode) next.setFullYear(next.getFullYear() + amount);
    else next.setMonth(next.getMonth() + amount);
    onChange(next.toLocaleDateString("sv-SE"));
  };
  const blanks = (date.getDay() + 6) % 7;
  const cells: { key: string; day: number; entry?: Entry }[] = [];
  const cursor = new Date(date);
  const m = cursor.getMonth();
  while (cursor.getMonth() === m) {
    const key = cursor.toLocaleDateString("sv-SE");
    cells.push({ key, day: cursor.getDate(), entry: days.get(key) });
    cursor.setDate(cursor.getDate() + 1);
  }
  const isCloud = !!diary.display.cloud;
  return (
    <>
      <div className="month-bar">
        <button
          type="button"
          aria-label={yearMode ? "Previous year" : "Previous month"}
          onClick={() => move(-1)}
        >
          ‹
        </button>
        <button
          type="button"
          className="month-title-btn"
          aria-pressed={yearMode}
          onClick={() => setYearMode((v) => !v)}
        >
          <strong>
            {yearMode
              ? String(year)
              : date.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}
          </strong>
        </button>
        <button
          type="button"
          aria-label={yearMode ? "Next year" : "Next month"}
          onClick={() => move(1)}
        >
          ›
        </button>
      </div>
      {yearMode ? (
        <div className="year-grid">
          {Array.from({ length: 12 }, (_, idx) => {
            const ym = `${year}-${String(idx + 1).padStart(2, "0")}`;
            const cnt = monthCounts.get(ym) ?? 0;
            const labelText = new Date(year, idx, 1).toLocaleDateString("en-GB", {
              month: "short",
            });
            return (
              <button
                type="button"
                key={ym}
                className={"year-cell" + (cnt ? " has-entry" : "")}
                onClick={() => {
                  onChange(`${ym}-01`);
                  setYearMode(false);
                }}
              >
                <span>{labelText}</span>
                {cnt > 0 && <small>{cnt}</small>}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="month">
          {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
            <small key={d}>{d}</small>
          ))}
          {Array.from({ length: blanks }, (_, i) => (
            <span key={`b-${i}`} />
          ))}
          {cells.map(({ key, day, entry }) => {
            if (!entry) return <span key={key}>{day}</span>;
            const sky = isCloud ? skyFor(diary.display, entry.id) : undefined;
            return (
              <button
                type="button"
                key={key}
                className={isCloud ? undefined : "has-entry"}
                data-sky={sky}
                aria-label={sky ? `${key} · ${skyNames[sky]}` : `${key} · with entries`}
                onClick={() => onOpen(key)}
              >
                {day}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}

export function openMenu(diary: Diary) {
  const back = diary.here();
  const destinations: [string, Shape, () => void][] = [
    ["Journal", "book", () => diary.feed()],
    ["Topics", "topics", () => diary.openTopics()],
    ["Marginalia", "margin", () => diary.openMarginalia()],
    ["Collections", "collect", () => diary.openCollections()],
    ["Practices", "book", () => diary.openPractices()],
    ["Calendar", "calendar", () => openCalendar(diary, today())],
    [
      "Connections",
      "connections",
      () => diary.openAllConnections(diary.entries.filter(diary.matches), back),
    ],
    ["Appearance", "appearance", () => openAppearance(diary)],
  ];
  diary.frame(
    "Menu",
    <>
      {destinations.map(([name, shape, open]) => {
        const current = name === diary.view;
        return (
          <button
            type="button"
            key={name}
            aria-current={current ? "page" : undefined}
            onClick={() => {
              diary.close();
              open();
            }}
          >
            <Glyph shape={shape} />
            {name}
            {current && (
              <span>
                <Glyph shape="check" />
              </span>
            )}
          </button>
        );
      })}
    </>,
    "menu",
  );
}

export function openExclusions(diary: Diary) {
  diary.frame("All except", <Exclusions diary={diary} />);
}
function Exclusions({ diary }: { diary: Diary }) {
  useDiary(diary);
  const practiceEntries = diary.journal.practices.map((p) => ({
    key: practiceKey(p.id),
    label: `${p.name} · practice`,
  }));
  return (
    <>
      {[
        { key: dreamKey, label: "Dream · type" },
        ...practiceEntries,
        ...diary.journal.topics().map((n) => ({ key: n, label: n })),
      ].map(({ key, label }) => (
        <button
          type="button"
          key={key}
          aria-pressed={diary.excluded.includes(key)}
          onClick={() => diary.toggleExcluded(key)}
        >
          {label}
        </button>
      ))}
      <hr />
      <button
        type="button"
        onClick={() => {
          diary.setDefaults(diary.excluded);
          diary.close();
        }}
      >
        Set as default
      </button>
      <button
        type="button"
        onClick={() => {
          diary.excluded = [];
          diary.close();
          diary.feed();
        }}
      >
        Show all
      </button>
      <button
        type="button"
        onClick={() => {
          diary.excluded = [...diary.journal.defaults];
          diary.close();
          diary.feed();
        }}
      >
        Restore default
      </button>
    </>
  );
}

export function openCollect(diary: Diary, e: Entry, n?: Note) {
  diary.frame(
    "Add to collection",
    <>
      {diary.journal.collections.map((c) => (
        <button type="button" key={c.id ?? c.name} onClick={() => diary.collectItem(c, e, n)}>
          {c.name}
        </button>
      ))}
      <button
        type="button"
        onClick={() => {
          openPrompt(diary, {
            title: "New collection",
            placeholder: "Collection name…",
            submitLabel: "Create",
            onSubmit: (raw) => {
              const c = diary.findOrCreateCollection(raw);
              if (c) diary.collectItem(c, e, n);
            },
          });
        }}
      >
        ＋ Collection
      </button>
    </>,
  );
}

export function openPracticePicker(diary: Diary, e: Entry) {
  diary.frame(
    "Practice",
    <>
      {diary.journal.practices.map((p) => (
        <button
          type="button"
          key={p.id}
          aria-pressed={e.practice === p.id}
          onClick={() => {
            diary.promptsHidden = false;
            diary.change({ practice: e.practice === p.id ? null : p.id }, e);
            diary.close();
          }}
        >
          {p.name}
        </button>
      ))}
      {e.practice && (
        <button
          type="button"
          onClick={() => {
            diary.change({ practice: null }, e);
            diary.close();
          }}
        >
          Remove practice
        </button>
      )}
      <button
        type="button"
        onClick={() =>
          openPracticeEditor(diary, undefined, (created) => {
            diary.promptsHidden = false;
            diary.change({ practice: created.id }, e);
          })
        }
      >
        ＋ New practice
      </button>
    </>,
  );
}

export function openPracticeEditor(
  diary: Diary,
  practice?: Practice,
  onCreated?: (p: Practice) => void,
) {
  diary.frame(
    practice ? "Edit practice" : "New practice",
    <PracticeEditor diary={diary} practice={practice} onCreated={onCreated} />,
  );
}
function PracticeEditor({
  diary,
  practice,
  onCreated,
}: {
  diary: Diary;
  practice?: Practice;
  onCreated?: (p: Practice) => void;
}) {
  const [name, setName] = useState(practice?.name ?? "");
  const [promptsText, setPromptsText] = useState((practice?.prompts ?? []).join("\n"));
  const nameRef = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    nameRef.current?.focus();
  }, []);
  return (
    <form
      className="prompt-form"
      onSubmit={(ev) => {
        ev.preventDefault();
        const saved = diary.savePractice({
          id: practice?.id,
          name,
          prompts: promptsText.split("\n"),
        });
        if (!saved) return;
        diary.close();
        if (!practice) onCreated?.(saved);
      }}
    >
      <input
        ref={nameRef}
        type="text"
        aria-label="Practice name"
        placeholder="Practice name (e.g. Morning pages)…"
        value={name}
        onChange={(ev) => setName(ev.target.value)}
      />
      <textarea
        aria-label="Prompts, one per line"
        placeholder="Prompts or questions, one per line…"
        rows={5}
        value={promptsText}
        onChange={(ev) => setPromptsText(ev.target.value)}
      />
      <div className="post-row">
        {practice && (
          <button
            type="button"
            className="delete"
            onClick={() => {
              if (!confirm(`Delete practice “${practice.name}”? Entries will stay.`)) return;
              diary.deletePractice(practice.id);
              diary.close();
            }}
          >
            Delete
          </button>
        )}
        <button type="button" onClick={() => diary.close()}>
          Cancel
        </button>
        <button type="submit" className="post-btn">
          Save
        </button>
      </div>
    </form>
  );
}
