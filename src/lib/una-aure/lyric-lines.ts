import type { Line } from "./types.ts";

/**
 * Filters out non-lyric credit lines when rendering or sharing full lyrics
 * (e.g. "Title - Artist" headers and "词：", "曲：", "编曲：", "Producer:" credits).
 */
const CREDIT =
  /^(?:作?词|作?曲|编曲|编配|制作人?|监制|混音|母带|和声|配唱|录音|吉他|贝斯|鼓|弦乐|键盘|出品|发行|企划|统筹|OP|SP|Lyrics?|Lyricist|Composer|Producer|Arranger|Written by|Composed by)\s*(?::|：|by\b)/i;

export function lyricLines(lines: readonly Line[], title: string, artist: string): Line[] {
  const head = (text: string) => {
    const flat = text.replace(/\s+/g, " ").trim();
    return flat.includes(" - ") && (flat.startsWith(title.trim()) || flat.includes(artist.trim()));
  };
  return lines.filter((line, i) => {
    const text = line.text.trim();
    if (!text) return false;
    if (CREDIT.test(text)) return false;
    if (i < 3 && head(text)) return false;
    return true;
  });
}
