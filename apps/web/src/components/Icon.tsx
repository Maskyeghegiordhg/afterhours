/**
 * AfterHours icon set: one grid (24px), one stroke weight (1.6), rounded joins.
 * Drawn for this app so every glyph shares the same optical weight.
 */
const paths = {
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></>,
  micOff: <><path d="M15 9.5V6a3 3 0 0 0-5.6-1.5M9 9v2a3 3 0 0 0 4.8 2.4M5.5 11a6.5 6.5 0 0 0 10.6 5M18.5 11c0 .7-.1 1.4-.3 2M12 17.5V21M4 4l16 16" /></>,
  cam: <><rect x="3" y="6.5" width="13" height="11" rx="2.5" /><path d="m16 10.5 4.2-2.4a.5.5 0 0 1 .8.4v7a.5.5 0 0 1-.8.4L16 13.5" /></>,
  camOff: <><path d="M10 6.5h3.5A2.5 2.5 0 0 1 16 9v3.5m0 3a2.5 2.5 0 0 1-2.5 2H5.5A2.5 2.5 0 0 1 3 15V9a2.5 2.5 0 0 1 2-2.45M16 10.5l4.2-2.4a.5.5 0 0 1 .8.4v7M4 4l16 16" /></>,
  screen: <><rect x="2.5" y="4" width="19" height="13" rx="2.5" /><path d="M8.5 21h7M12 17v4M12 13.5V8m-2.5 2.5L12 8l2.5 2.5" /></>,
  screenOff: <><rect x="2.5" y="4" width="19" height="13" rx="2.5" /><path d="M8.5 21h7M12 17v4M9.5 8.5l5 5m0-5-5 5" /></>,
  chat: <path d="M20 12a8 8 0 0 1-11.6 7.1L4 20l1-4A8 8 0 1 1 20 12Z" />,
  queue: <path d="M4 6h11M4 11h11M4 16h7M17.5 13.5v7l4-3.5-4-3.5Z" />,
  people: <><circle cx="9" cy="8.5" r="3.5" /><path d="M2.5 20c.6-3.4 3.3-5.5 6.5-5.5s5.9 2.1 6.5 5.5M16 5.2a3.5 3.5 0 0 1 0 6.6M18.5 14.8c1.6.8 2.7 2.6 3 5.2" /></>,
  smile: <><circle cx="12" cy="12" r="9" /><path d="M8.5 14.5c.9 1.2 2.1 1.8 3.5 1.8s2.6-.6 3.5-1.8M9 9.5v.5M15 9.5v.5" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" /></>,
  leave: <path d="M14 4h3.5A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5H14M10 16l-4-4 4-4M6 12h10" />,
  play: <path d="M7 4.8v14.4a.8.8 0 0 0 1.2.7l11.3-7.2a.8.8 0 0 0 0-1.4L8.2 4.1a.8.8 0 0 0-1.2.7Z" fill="currentColor" />,
  pause: <><rect x="6" y="4.5" width="4" height="15" rx="1.2" fill="currentColor" /><rect x="14" y="4.5" width="4" height="15" rx="1.2" fill="currentColor" /></>,
  next: <><path d="M5 5.5v13l10-6.5-10-6.5Z" fill="currentColor" /><path d="M19 5v14" /></>,
  volume: <><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4Z" /><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11" /></>,
  volumeOff: <><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4Z" /><path d="m16 9.5 5 5m0-5-5 5" /></>,
  expand: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  shrink: <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />,
  theatre: <><rect x="2.5" y="6" width="19" height="12" rx="2" /><path d="M2.5 15h19" /></>,
  pip: <><rect x="2.5" y="4.5" width="19" height="15" rx="2.5" /><rect x="12" y="11.5" width="7" height="5" rx="1" fill="currentColor" stroke="none" /></>,
  link: <path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" />,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2.5" /><path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  plus: <path d="M12 5v14M5 12h14" />,
  lock: <><rect x="4.5" y="10.5" width="15" height="10" rx="2.5" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></>,
  unlock: <><rect x="4.5" y="10.5" width="15" height="10" rx="2.5" /><path d="M8 10.5V8a4 4 0 0 1 7.7-1.5" /></>,
  crown: <path d="M4 17.5h16M5 17.5 3.5 7.5l5 3.5L12 5l3.5 6 5-3.5-1.5 10" />,
  pin: <path d="M14.5 3.5 20.5 9.5M16 5l-4.5 4.5-4-1-2 2 9 9 2-2-1-4L20 9M9 15l-5 5" />,
  reply: <path d="M9.5 7 4.5 12l5 5M5 12h9.5a5 5 0 0 1 5 5v1" />,
  edit: <path d="M14.5 5.5 18.5 9.5M4 20l1-5L15.8 4.2a1.4 1.4 0 0 1 2 0l2 2a1.4 1.4 0 0 1 0 2L9 19l-5 1Z" />,
  trash: <path d="M4.5 6.5h15M9.5 6.5V4.5h5v2M6.5 6.5l1 13h9l1-13M10 10.5v5.5M14 10.5v5.5" />,
  film: <><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M7 4v16M17 4v16M3 9h4M17 9h4M3 15h4M17 15h4" /></>,
  file: <path d="M13.5 3.5H7A2.5 2.5 0 0 0 4.5 6v12A2.5 2.5 0 0 0 7 20.5h10a2.5 2.5 0 0 0 2.5-2.5V9.5l-6-6Zm0 0v6h6" />,
  youtube: <><rect x="2.5" y="5.5" width="19" height="13" rx="4" /><path d="m10 9.2 5 2.8-5 2.8V9.2Z" fill="currentColor" /></>,
  signal: <path d="M5 19v-3M10 19v-7M15 19V9M20 19V5" />,
  grid: <><rect x="3.5" y="3.5" width="7.5" height="7.5" rx="2" /><rect x="13" y="3.5" width="7.5" height="7.5" rx="2" /><rect x="3.5" y="13" width="7.5" height="7.5" rx="2" /><rect x="13" y="13" width="7.5" height="7.5" rx="2" /></>,
  sofa: <path d="M5 11V8.5A2.5 2.5 0 0 1 7.5 6h9A2.5 2.5 0 0 1 19 8.5V11M3.5 11a1.5 1.5 0 0 1 3 0v2h11v-2a1.5 1.5 0 0 1 3 0v5.5a1.5 1.5 0 0 1-1.5 1.5h-14A1.5 1.5 0 0 1 3.5 16.5V11ZM6 18v2M18 18v2" />,
  gamepad: <><path d="M7.5 7h9a5 5 0 0 1 4.8 6.3l-1 3.6a2.4 2.4 0 0 1-4 1L14 16h-4l-2.3 2a2.4 2.4 0 0 1-4-1l-1-3.7A5 5 0 0 1 7.5 7Z" /><path d="M8 10v3M6.5 11.5h3M15.5 11h.01M17.5 12.5h.01" /></>,
  leaf: <path d="M5 19c0-8 5-13 15-14-1 10-6 15-14 15M5 19l7-7" />,
  headphones: <path d="M4 15v-3a8 8 0 0 1 16 0v3M4 15a2 2 0 0 1 2-2h1v7H6a2 2 0 0 1-2-2v-3Zm16 0a2 2 0 0 0-2-2h-1v7h1a2 2 0 0 0 2-2v-3Z" />,
  deafen: <path d="M4 15v-3a8 8 0 0 1 13.7-5.6M20 12v3M4 15a2 2 0 0 1 2-2h1v7H6a2 2 0 0 1-2-2v-3Zm16 0a2 2 0 0 0-2-2h-1v7M3 3l18 18" />,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></>,
  more: <><circle cx="6" cy="12" r="1.3" fill="currentColor" /><circle cx="12" cy="12" r="1.3" fill="currentColor" /><circle cx="18" cy="12" r="1.3" fill="currentColor" /></>,
  windows: <path d="M3.5 5.5 10.5 4.5v7h-7v-6ZM12.5 4.2 20.5 3v8.5h-8V4.2ZM3.5 12.5h7v7l-7-1v-6ZM12.5 12.5h8V21l-8-1.2v-7.3Z" />,
  phone: <><rect x="6.5" y="2.5" width="11" height="19" rx="2.5" /><path d="M10.5 18.5h3" /></>,
  globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3Z" /></>,
  arrow: <path d="M5 12h14m-5-5 5 5-5 5" />,
  vote: <path d="M7 11l5-6 5 6M12 5v14" />,
  folder: <path d="M3.5 7.5A2.5 2.5 0 0 1 6 5h3.2l2.3 2.5H18A2.5 2.5 0 0 1 20.5 10v7a2.5 2.5 0 0 1-2.5 2.5H6A2.5 2.5 0 0 1 3.5 17V7.5Z" />,
  seats: <><path d="M4 4.5c5-1.3 11-1.3 16 0v7c-5-1.3-11-1.3-16 0v-7Z" /><path d="M4.5 20v-3a1.5 1.5 0 0 1 1.5-1.5h1.5A1.5 1.5 0 0 1 9 17v3M15 20v-3a1.5 1.5 0 0 1 1.5-1.5H18a1.5 1.5 0 0 1 1.5 1.5v3M9.8 20v-3" /></>,
  subtitles: <><rect x="2.5" y="5" width="19" height="14" rx="2.5" /><path d="M6 12h4M13 12h5M6 15.5h7M16 15.5h2" /></>,
  back10: <><path d="M5 8.5A8 8 0 1 1 4 13M5 4v4.5h4.5" /><path d="M10 10.5v5M14 10.5a1.3 1.3 0 0 1 1.3 1.3v2.4a1.3 1.3 0 0 1-2.6 0v-2.4a1.3 1.3 0 0 1 1.3-1.3Z" /></>,
  fwd10: <><path d="M19 8.5A8 8 0 1 0 20 13M19 4v4.5h-4.5" /><path d="M9.5 10.5v5M13.5 10.5a1.3 1.3 0 0 1 1.3 1.3v2.4a1.3 1.3 0 0 1-2.6 0v-2.4a1.3 1.3 0 0 1 1.3-1.3Z" /></>,
  wifiOff: <path d="M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 4-2.4M19 13a10 10 0 0 0-2.4-1.7M2 9.5a15 15 0 0 1 4.3-2.9M22 9.5A15 15 0 0 0 10.5 5M12 20h.01" />,
} as const;

export type IconName = keyof typeof paths;

export function Icon({ name, size = 20, className = "", strokeWidth = 1.6 }: { name: IconName; size?: number; className?: string; strokeWidth?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {paths[name]}
    </svg>
  );
}

/** Wordmark: a crescent moon cut by a horizon line. */
export function Logo({ size = 28, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <defs>
        <linearGradient id="ah-l" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#F5F5FA" />
          <stop offset="1" stopColor="rgb(var(--accent))" />
        </linearGradient>
      </defs>
      <path d="M20.5 4.6A12 12 0 1 0 27.4 20 9.5 9.5 0 0 1 20.5 4.6Z" fill="url(#ah-l)" />
      <rect x="3" y="21.2" width="26" height="1.6" rx=".8" fill="#080A10" />
    </svg>
  );
}
