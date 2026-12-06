import { TONE } from "./palette.ts";

export type SheetTone = { main: string; soft: string; keyY?: number };

export function cardTone(tone?: SheetTone): { title: string; icon: string; handle: string } {
  return tone
    ? { title: tone.main, icon: tone.main, handle: tone.soft }
    : { title: TONE.rose, icon: TONE.pink, handle: "rgba(181,119,137,.28)" };
}
