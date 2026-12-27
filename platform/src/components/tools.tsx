// The few tools above the text: what catches a moment.
import type { Diary } from "~/data/diary";
import type { Shape } from "~/lib/glyphs";
import { Glyph } from "./marks";
import { External, openMore } from "./panels";

export function Tools({ diary }: { diary: Diary }) {
  const { data: e, frosted } = diary;
  const tool = (
    name: string,
    shape: Shape,
    act: () => void,
    more: { on?: boolean; className?: string; "aria-haspopup"?: "dialog" } = {},
  ) => {
    const { on, ...rest } = more;
    return (
      <button
        type="button"
        onClick={act}
        {...rest}
        {...(frosted && { "aria-label": name, title: name, "aria-pressed": on })}
      >
        {frosted && <Glyph shape={shape} />}
        {(on && !frosted ? "✓ " : "") + name}
      </button>
    );
  };
  const photo = e.photos.length ? "Add photo" : "Photo";
  return (
    <div id="tools">
      {tool("Dream", "moon", () => diary.change({ dream: !e.dream }), { on: !!e.dream })}
      <label className="photoPicker" title={photo}>
        {frosted && <Glyph shape="photo" />}
        {photo}
        <input
          type="file"
          accept="image/*"
          multiple
          onChange={(ev) => {
            const files = [...ev.target.files!];
            if (files.length) void diary.attachPhotos(e, files);
            ev.target.value = "";
          }}
        />
      </label>
      {diary.known &&
        tool(
          "Connections",
          "connections",
          () => diary.openConnections([e, ...diary.journal.neighbors(e)], diary.here(), e),
          { className: "roomy" },
        )}
      {tool("More", "more", () => openMore(diary), {
        className: "more",
        "aria-haspopup": "dialog",
      })}
      <span id="photoStatus" role="status">
        {diary.photoState.get(e)}
      </span>
      {e.notes.map(
        (n) =>
          n.url && (
            <div key={n.id}>
              <External url={n.url} />
            </div>
          ),
      )}
    </div>
  );
}
