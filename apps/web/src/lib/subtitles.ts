/** Small SRT/WebVTT parser. Cues are plain text: markup in the file is dropped, never rendered as HTML. */
export interface Cue {
  start: number;
  end: number;
  text: string;
}

const TIME = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;
const toSeconds = (s: string) => {
  const m = s.match(TIME);
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]!.padEnd(3, "0")) / 1000 : NaN;
};

const ENTITIES: Record<string, string> = { "&lt;": "<", "&gt;": ">", "&nbsp;": " ", "&amp;": "&" };

export function parseSubtitles(raw: string): Cue[] {
  const cues: Cue[] = [];
  for (const block of raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split(/\n{2,}/)) {
    const lines = block.split("\n");
    const i = lines.findIndex((l) => l.includes("-->"));
    if (i < 0) continue;
    const [a, b] = lines[i]!.split("-->");
    const start = toSeconds(a!);
    const end = toSeconds(b!);
    const text = lines
      .slice(i + 1)
      .join("\n")
      .replace(/<[^>]*>/g, "")
      .replace(/\{\\[^}]*\}/g, "")
      .replace(/&(lt|gt|nbsp|amp);/g, (e) => ENTITIES[e]!)
      .trim();
    if (isFinite(start) && isFinite(end) && end > start && text) cues.push({ start, end, text });
  }
  return cues.sort((x, y) => x.start - y.start);
}

/** Text on screen at time t (overlapping cues stack). */
export function cueAt(cues: Cue[], t: number): string {
  // Binary search for the last cue that has started, then look back over a few overlapping ones.
  let lo = 0;
  let hi = cues.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid]!.start <= t) lo = mid + 1;
    else hi = mid;
  }
  const out: string[] = [];
  for (let i = Math.max(0, lo - 6); i < lo; i++) if (cues[i]!.end > t) out.push(cues[i]!.text);
  return out.join("\n");
}

/** Subtitle files are often not UTF-8; fall back to Windows-1252 rather than showing �. */
export async function readSubtitles(file: Blob): Promise<Cue[]> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return parseSubtitles(new TextDecoder("utf-16le").decode(buf));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return parseSubtitles(new TextDecoder("utf-16be").decode(buf));
  try {
    return parseSubtitles(new TextDecoder("utf-8", { fatal: true }).decode(buf));
  } catch {
    return parseSubtitles(new TextDecoder("windows-1252").decode(buf));
  }
}
