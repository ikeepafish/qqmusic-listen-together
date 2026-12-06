import type { ReactNode } from "react";

type IconProps = { size?: number; color?: string; fill?: boolean; frame?: Frame };

export type Frame = { box: string };
export const FRAME_SVG = { preserveAspectRatio: "none" as const, overflow: "visible" as const };
export const FRAME_PATH = { vectorEffect: "non-scaling-stroke" as const };

export const HEADPHONES_PATH =
  "M4.5 15.5V12a7.5 7.5 0 0 1 15 0v3.5M6.75 13A2.25 2.25 0 0 1 9 15.25v2.5a2.25 2.25 0 0 1-4.5 0v-2.5A2.25 2.25 0 0 1 6.75 13ZM17.25 13a2.25 2.25 0 0 1 2.25 2.25v2.5a2.25 2.25 0 0 1-4.5 0v-2.5A2.25 2.25 0 0 1 17.25 13Z";

export const NIGHT_MOON =
  "M11.1 5.77A7.13 7.13 0 1 0 18.98 13.65A5.7 5.7 0 0 1 11.1 5.77ZM18.12 3.56v3M16.62 5.06h3";
export const NIGHT_SUN =
  "M12 8.4a3.6 3.6 0 1 1 0 7.2 3.6 3.6 0 0 1 0-7.2ZM12 3.9v1.8M12 18.3v1.8M3.9 12h1.8M18.3 12h1.8M6.24 6.24l1.26 1.26M16.5 16.5l1.26 1.26M6.24 17.76 7.5 16.5M16.5 7.5l1.26-1.26";

export function SearchIcon({ size = 18, color = "currentColor" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" aria-hidden="true">
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.5 4.5" />
    </svg>
  );
}

/** Sliders / settings icon (24-grid, 1.5 stroke, round caps). */
export function SettingsIcon({ size = 19, color = "currentColor" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 7h9M17 7h3M15 5v4M4 17h3M11 17h9M9 15v4" />
    </svg>
  );
}

/** Minimalist house outline for returning directly to Home from nested views. */
export function HomeIcon({ size = 18, color = "currentColor" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4.5 10.8 12 4.5l7.5 6.3M6.5 9.5V19a1.5 1.5 0 0 0 1.5 1.5h8a1.5 1.5 0 0 0 1.5-1.5V9.5" />
    </svg>
  );
}

/**
 * Edit / delete glyphs for small row keys: same drawing, fit and line weight as the message
 * action bar they come from (pencil from Lucide, ISC). `fit` = [scale, centre x, centre y]
 * in the 24 grid; the line stays 1.0625px on screen whatever the size.
 */
const ACTION_LINES = {
  edit: {
    fit: [0.825, 12, 12],
    draw: (
      <>
        <path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" />
        <path d="m15 5 4 4" />
      </>
    ),
  },
  delete: {
    fit: [1.224, 12, 12.2],
    draw: <path d="M6 7.5h12M9.8 7.5V5.6h4.4v1.9M7.4 7.5l.8 11.3h7.6l.8-11.3M10.5 10.8v5M13.5 10.8v5" />,
  },
} as const;
const ACTION_LINE_PX = (1.5 * 17) / 24;

export function ActionGlyph({ action, size, color = "currentColor" }: { action: keyof typeof ACTION_LINES; size: number; color?: string }) {
  const { fit, draw } = ACTION_LINES[action];
  const [k, cx, cy] = fit;
  const stroke = (ACTION_LINE_PX * 24) / size;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" style={{ flex: "none", color }}>
      <g transform={`translate(12 12) scale(${k}) translate(${-cx} ${-cy})`} strokeWidth={stroke / k}>
        {draw}
      </g>
    </svg>
  );
}

export function ChevronRightIcon({ size = 14, color = "currentColor" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

export function ClockIcon({ size = 20, color = "currentColor" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="8" />
      <path d="M12 7.5V12l3 2" />
    </svg>
  );
}

export const HEART_PATH =
  "M12 5.4C10.8 3.2 8.6 2 6.3 2.1C3.7 2.3 2 4.4 2 7.4C2 12.3 6.3 17 10.5 20.8Q12 22.2 13.5 20.8C17.7 17 22 12.3 22 7.4C22 4.4 20.3 2.3 17.7 2.1C15.4 2 13.2 3.2 12 5.4Z";

export function HeartIcon({
  size = 20,
  color = "currentColor",
  fill = false,
  scale = 1,
  frame,
}: IconProps & { scale?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox={frame?.box ?? "0 0 24 24"}
      fill={fill ? color : "none"}
      stroke={fill ? "none" : color}
      strokeWidth={1.5}
      strokeLinejoin="round"
      aria-hidden="true"
      {...(frame ? FRAME_SVG : null)}
    >
      <path
        {...(frame ? FRAME_PATH : null)}
        d={HEART_PATH}
        transform={scale === 1 ? undefined : `translate(12 12) scale(${scale}) translate(-12 -12)`}
      />
    </svg>
  );
}

export function NextUpIcon({ size = 20, color = "currentColor", frame }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox={frame?.box ?? "0.75 0 24 24"}
      fill="none"
      stroke={color}
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...(frame ? FRAME_SVG : null)}
    >
      <path
        {...(frame ? FRAME_PATH : null)}
        d="M11.5 17.2L6.6 20a1 1 0 0 1-1.6-.9V4.9a1 1 0 0 1 1.6-.9l12.2 7.1a1 1 0 0 1 0 1.8M14.5 18.5H20.5M17.5 15.5V21.5"
      />
    </svg>
  );
}

export function QueueAddIcon({ size = 20, color = "currentColor", frame }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox={frame?.box ?? "0 0 24 24"}
      fill="none"
      stroke={color}
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...(frame ? FRAME_SVG : null)}
    >
      <path {...(frame ? FRAME_PATH : null)} d="M4 6h16M4 12h10M4 18h7M18 14v7M14.5 17.5h7" />
    </svg>
  );
}

function HomeLine({ size = 18, color = "currentColor", children }: IconProps & { children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

export function DailyIcon(props: IconProps) {
  return (
    <HomeLine {...props}>
      <path d="M5.5 5h13a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM8 3v3.5M16 3v3.5M3.5 9.5h17M12.25 16.5v-5l2.5.9" />
      <circle cx="10.75" cy="16.5" r="1.5" />
    </HomeLine>
  );
}

export function DiscIcon(props: IconProps) {
  return (
    <HomeLine {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 5.7a6.3 6.3 0 0 1 6.3 6.3M12 18.3A6.3 6.3 0 0 1 5.7 12" />
      <circle cx="12" cy="12" r="2.6" />
    </HomeLine>
  );
}

export function RiseIcon(props: IconProps) {
  return (
    <HomeLine {...props}>
      <path d="M3.5 17l5-5 3.5 3.5 7.5-7.5M14.5 8h5v5" />
    </HomeLine>
  );
}

export function SmallHeadphonesIcon(props: IconProps) {
  return (
    <HomeLine {...props}>
      <path d="M5.5 16v-3a6.5 6.5 0 0 1 13 0v3M5.5 14.5h2.5v5H5.5zM16 14.5h2.5v5H16z" />
    </HomeLine>
  );
}

export function BookmarkHeartIcon(props: IconProps) {
  return (
    <HomeLine {...props}>
      <path d="M7 3.5h10a1.5 1.5 0 0 1 1.5 1.5v15.5L12 16.5l-6.5 4V5A1.5 1.5 0 0 1 7 3.5zM12 12.2c-1.8-1.3-2.8-2.4-2.8-3.6a1.4 1.4 0 0 1 2.8-.5 1.4 1.4 0 0 1 2.8.5c0 1.2-1 2.3-2.8 3.6z" />
    </HomeLine>
  );
}

/** Lucide messages-square (ISC, see LICENSE-lucide). */
export function NoteBubblesIcon({ size = 20, color = "currentColor" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.82} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <g transform="translate(12 12) scale(.825) translate(-12 -12)">
        <path d="M16 10a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 14.286V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
        <path d="M20 9a2 2 0 0 1 2 2v10.286a.71.71 0 0 1-1.212.502l-2.202-2.202A2 2 0 0 0 17.172 19H10a2 2 0 0 1-2-2v-1" />
      </g>
    </svg>
  );
}

export function NoteMarkIcon({ size = 12, color = "currentColor" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinejoin="round" role="img" aria-label="这句有留言">
      <path d="M4 5h16v11H9l-5 4z" />
    </svg>
  );
}

export function HeadphonesIcon({ size = 20, color = "currentColor" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.76} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <g transform="translate(12 12) scale(.85) translate(-12 -12.25)">
        <path d={HEADPHONES_PATH} />
      </g>
    </svg>
  );
}

export function StatsIcon({ size = 20, color = "currentColor" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" aria-hidden="true">
      <path d="M4 20h16M7 16v-4M12 16V8M17 16v-6" />
    </svg>
  );
}

export function PrevIcon({ size = 20, color = "currentColor" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
      <path d="M18 6l-9 6 9 6zM6 6v12" />
    </svg>
  );
}

export function NextIcon({ size = 20, color = "currentColor" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l9 6-9 6zM18 6v12" />
    </svg>
  );
}

export function PlayIcon({ size = 18, color = "currentColor" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={color} aria-hidden="true">
      <path d="M9.2 5.5v13l10.5-6.5z" />
    </svg>
  );
}

export function PauseIcon({ size = 18, color = "currentColor" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={color} aria-hidden="true">
      <rect x="6" y="5" width="3.6" height="14" rx="1" />
      <rect x="14.4" y="5" width="3.6" height="14" rx="1" />
    </svg>
  );
}

/** Lucide external-link (ISC, see LICENSE-lucide). */
export function ShareIcon({ size = 22, color = "currentColor", frame }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox={frame?.box ?? "0 0 24 24"}
      fill="none"
      stroke={color}
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...(frame ? FRAME_SVG : null)}
    >
      <path
        {...(frame ? FRAME_PATH : null)}
        d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"
      />
    </svg>
  );
}

export function QueueIcon({ size = 22, color = "currentColor" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" aria-hidden="true">
      <circle cx="5" cy="7" r=".7" fill={color} />
      <circle cx="5" cy="12" r=".7" fill={color} />
      <circle cx="5" cy="17" r=".7" fill={color} />
      <path d="M9 7h11M9 12h11M9 17h11" />
    </svg>
  );
}

export function ModeIcon({
  mode,
  size = 22,
  color = "currentColor",
}: {
  mode: "order" | "shuffle" | "single";
  size?: number;
  color?: string;
}) {
  if (mode === "shuffle") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 7h3.5c4 0 5 10 9 10H20M17 14l3 3-3 3M4 17h3.5c1.3 0 2.2-1 3-2.3M13.5 9.3c.8-1.3 1.7-2.3 3-2.3H20M17 4l3 3-3 3" />
      </svg>
    );
  }
  if (mode === "single") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M17 2l4 4-4 4" />
        <path d="M3 11v-1a4 4 0 0 1 4-4h14" />
        <path d="M7 22l-4-4 4-4" />
        <path d="M21 13v1a4 4 0 0 1-4 4H3" />
        <path d="M10.6 10.4 12.3 9v6" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M17 2l4 4-4 4" />
      <path d="M3 11v-1a4 4 0 0 1 4-4h14" />
      <path d="M7 22l-4-4 4-4" />
      <path d="M21 13v1a4 4 0 0 1-4 4H3" />
    </svg>
  );
}

export function MoreDotsIcon({ size = 18, color = "currentColor" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={color} aria-hidden="true">
      <circle cx="6" cy="12" r="1.5" />
      <circle cx="12" cy="12" r="1.5" />
      <circle cx="18" cy="12" r="1.5" />
    </svg>
  );
}

export function CloseXIcon({ size = 18, color = "currentColor" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.6} strokeLinecap="round" aria-hidden="true">
      <path d="M7 7l10 10M17 7L7 17" />
    </svg>
  );
}

export function CheckIcon({ size = 16, color = "currentColor" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

export function SendArrowIcon({ size = 16, color = "currentColor" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 19V5M6 11l6-6 6 6" />
    </svg>
  );
}

export function SingerIcon({ size = 20, color = "currentColor" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="9" r="3.5" />
      <path d="M5.5 19a6.5 6.5 0 0 1 13 0" />
    </svg>
  );
}

export function AlbumIcon({ size = 20, color = "currentColor" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="2.5" />
    </svg>
  );
}

export function EnvelopeIcon({ size = 20, color = "currentColor" }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3.5" y="6" width="17" height="12" rx="1.8" />
      <path d="M4.2 7.2L12 12.8l7.8-5.6" />
    </svg>
  );
}
