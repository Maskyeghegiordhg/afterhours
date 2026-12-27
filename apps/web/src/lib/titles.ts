/** Turns release-style file names into something you'd print on a poster. Pure functions, unit-tested. */

export interface ParsedTitle {
  title: string;
  year?: number;
  season?: number;
  episode?: number;
  episodeTitle?: string;
}

const VIDEO_EXT = /\.(mp4|m4v|mkv|webm|mov|avi|ogv|ts|m2ts|mpg|mpeg|3gp|wmv|flv)$/i;
const SUB_EXT = /\.(srt|vtt)$/i;
/** From the first of these words on, a file name describes the release, not the film. */
const JUNK =
  /\b(2160p|1440p|1080p|1080i|720p|576p|480p|4k|uhd|hdr10?\+?|dolby ?vision|dv|10bit|8bit|x26[45]|h ?26[45]|hevc|avc|av1|xvid|divx|blu-?ray|b[dr]rip|web-?dl|web-?rip|webrip|hdtv|dvdrip|dvdscr|remux|proper|repack|extended|unrated|remastered|imax|multi|dual ?audio|aac\d?|e?ac3|ddp?\d?|dts(-hd)?|truehd|atmos|flac|opus|yify|yts|rarbg|amzn|nf|dsnp|hmax|esubs?|msubs?)\b/i;

export const isVideoName = (n: string) => VIDEO_EXT.test(n) && !/^\._/.test(n);
export const isSubtitleName = (n: string) => SUB_EXT.test(n) && !/^\._/.test(n);

const clean = (s: string) =>
  s
    .replace(/[\s\-–:,([]+$/g, "")
    .replace(/^[\s\-–:,)\]]+/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();

export function parseTitle(fileName: string): ParsedTitle {
  const base = fileName.replace(VIDEO_EXT, "");
  // Dots and underscores are separators, unless the name already uses spaces ("Mr. Smith.mkv").
  let s = (/\s/.test(base) ? base.replace(/_/g, " ") : base.replace(/[._]+/g, " ")).replace(/^\s*[[(][^\])]*[\])]\s*/, "");
  if (!s.trim()) s = base;

  const ep = s.match(/\bs(\d{1,2})[ .-]*e(\d{1,3})\b/i) ?? s.match(/\b(\d{1,2})x(\d{2,3})\b/);
  if (ep && ep.index !== undefined) {
    const before = clean(s.slice(0, ep.index));
    const yearInName = before.match(/^(.+?)[ (]+((?:19|20)\d{2})\)?$/);
    const rest = s.slice(ep.index + ep[0].length);
    const junk = rest.search(JUNK);
    const episodeTitle = clean(junk >= 0 ? rest.slice(0, junk) : rest);
    return {
      title: clean(yearInName?.[1] ?? before) || clean(base),
      year: yearInName ? Number(yearInName[2]) : undefined,
      season: Number(ep[1]),
      episode: Number(ep[2]),
      episodeTitle: episodeTitle || undefined,
    };
  }

  const junk = s.search(JUNK);
  const head = junk > 0 ? s.slice(0, junk) : s;
  // The release year is the last plausible year that isn't the title itself ("2012", "Blade Runner 2049 2017").
  const max = new Date().getFullYear() + 1;
  const years = [...head.matchAll(/(?:19|20)\d{2}/g)].filter((m) => m.index > 0 && Number(m[0]) <= max && !/\d/.test(head[m.index - 1] ?? "") && !/\d/.test(head[m.index + 4] ?? ""));
  const y = years.at(-1);
  const title = clean(y ? head.slice(0, y.index) : head);
  return { title: title || clean(s) || fileName, year: y ? Number(y[0]) : undefined };
}

export function qualityLabel(height?: number, width?: number) {
  if (!height) return undefined;
  // Widescreen films are often 3840×1600 or 1920×800, so width decides as well.
  if (height >= 2000 || (width ?? 0) >= 3800) return "4K";
  if (height >= 1400 || (width ?? 0) >= 2500) return "1440p";
  if (height >= 1000 || (width ?? 0) >= 1900) return "1080p";
  if (height >= 700 || (width ?? 0) >= 1260) return "720p";
  return "SD";
}

/** Subtitle files that belong to a video: same name, optionally followed by a language ("Film.en.srt"). */
export function subtitleFor(videoName: string, subName: string): { label: string } | null {
  const v = videoName.replace(VIDEO_EXT, "").toLowerCase();
  const s = subName.replace(SUB_EXT, "").toLowerCase();
  if (s === v) return { label: "Subtitles" };
  if (!s.startsWith(v) || !/^[ ._-]/.test(s.slice(v.length))) return null;
  const tag = s.slice(v.length).replace(/^[ ._-]+/, "");
  if (/^\d+$/.test(tag)) return null;
  const code = tag.split(/[ ._-]/)[0]!;
  try {
    const name = /^[a-z]{2,3}$/.test(code) ? new Intl.DisplayNames(["en"], { type: "language" }).of(code) : undefined;
    return { label: name && name !== code ? name : tag };
  } catch {
    return { label: tag };
  }
}
