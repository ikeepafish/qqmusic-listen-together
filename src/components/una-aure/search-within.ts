import type { AlbumInfo, PlaylistSummary, SingerInfo, Song } from "../../lib/una-aure/types.ts";

export type SearchPool = {
  songs?: Song[];
  singers?: SingerInfo[];
  albums?: AlbumInfo[];
  lists?: PlaylistSummary[];
};

const fold = (text: string) => text.toLowerCase().replace(/\s+/g, "");

export function searchWithin(pool: SearchPool, q: string): Required<SearchPool> {
  const needle = fold(q);
  const hit = (...fields: (string | undefined)[]) =>
    fields.some((f) => f !== undefined && fold(f).includes(needle));
  const seen = new Set<string>();
  return {
    songs: (pool.songs ?? []).filter((s) => {
      if (seen.has(s.mid) || !hit(s.title, s.artist, s.albumName)) return false;
      seen.add(s.mid);
      return true;
    }),
    singers: (pool.singers ?? []).filter((s) => hit(s.name)),
    albums: (pool.albums ?? []).filter((a) => hit(a.name, a.artist)),
    lists: (pool.lists ?? []).filter((p) => hit(p.title)),
  };
}
