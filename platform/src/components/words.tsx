// An entry's text and photographs as they are read: on the sheet, in the feed, in the photo menu.
import type { Entry, PhotoItem } from "~/data/journal";
import { photoBreak, photoOptions, pieces } from "~/lib/text";

/** Text with its bold, italic, quotes and links; with `marked` also highlights and underlines. */
export const Words = ({
  e,
  from,
  to,
  marked,
}: {
  e: Entry;
  from?: number;
  to?: number;
  marked?: boolean;
}) =>
  pieces(e, from, to).map((p, i) => (
    <span key={i} style={p.style} className={marked && p.className ? p.className : undefined}>
      {p.lead}
      {p.text}
    </span>
  ));

export function Photograph({
  e,
  photo,
  onLoad,
}: {
  e: Entry;
  photo?: PhotoItem;
  onLoad?: () => void;
}) {
  const src = photo?.url ?? e.photo;
  if (!src) return null;
  const p = photoOptions(e, photo ? photo.layout : e.photoLayout);
  return (
    <img
      alt="Journal photo"
      className={`journalPhoto ${p.placement} ${p.size}${p.crop ? " crop" : ""}`}
      src={src}
      onLoad={onLoad}
    />
  );
}

/** The whole entry for reading, with its photographs in their places. */
export function Reading({ e }: { e: Entry }) {
  const all: PhotoItem[] = e.photos?.length
    ? e.photos
    : e.photo
      ? [{ id: e.photoId || "0", url: e.photo, layout: e.photoLayout }]
      : [];
  const at = photoBreak(e);
  const inline = at >= 0 && all.length > 0;
  const above = all.filter(
    (p, i) => !(i === 0 && inline) && photoOptions(e, p.layout).placement === "above",
  );
  const attached = all.filter(
    (p, i) => !(i === 0 && inline) && photoOptions(e, p.layout).placement !== "above",
  );
  const group = (items: PhotoItem[]) =>
    items.length === 1 ? (
      <Photograph e={e} photo={items[0]} />
    ) : items.length > 1 ? (
      <span className="photo-strip">
        {items.map((p) => (
          <Photograph key={p.id} e={e} photo={p} />
        ))}
      </span>
    ) : null;
  return (
    <>
      {group(above)}
      {inline ? (
        <>
          <span>
            <Words e={e} to={at} marked />
          </span>
          <Photograph e={e} photo={all[0]} />
          <span>
            <Words e={e} from={at} marked />
          </span>
        </>
      ) : (
        <span>
          <Words e={e} marked />
        </span>
      )}
      {group(attached)}
    </>
  );
}
