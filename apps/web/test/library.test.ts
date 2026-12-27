import assert from "node:assert/strict";
import { test } from "node:test";
import { isVideoName, parseTitle, qualityLabel, subtitleFor } from "../src/lib/titles.ts";
import { cueAt, parseSubtitles, readSubtitles } from "../src/lib/subtitles.ts";

test("film names", () => {
  const t = (n: string) => parseTitle(n);
  assert.deepEqual(t("The.Matrix.1999.1080p.BluRay.x264.mkv"), { title: "The Matrix", year: 1999 });
  assert.deepEqual(t("Blade Runner 2049 (2017) [2160p] HDR.mkv"), { title: "Blade Runner 2049", year: 2017 });
  assert.deepEqual(t("2012.2009.720p.mp4"), { title: "2012", year: 2009 });
  assert.deepEqual(t("1917.mp4"), { title: "1917", year: undefined });
  assert.equal(t("Mr. Smith Goes to Washington.mp4").title, "Mr. Smith Goes to Washington");
  assert.equal(t("[Group] Night Train.mkv").title, "Night Train");
  assert.equal(t("holiday_video.mov").title, "holiday video");
  assert.equal(t("1080p.mp4").title, "1080p");
});

test("episode names", () => {
  assert.deepEqual(parseTitle("Dark.Harbour.S02E05.The.Long.Tide.1080p.WEB-DL.mkv"), { title: "Dark Harbour", year: undefined, season: 2, episode: 5, episodeTitle: "The Long Tide" });
  assert.deepEqual(parseTitle("Dark Harbour 2021 - 1x03.mp4"), { title: "Dark Harbour", year: 2021, season: 1, episode: 3, episodeTitle: undefined });
});

test("file kinds and quality", () => {
  assert.ok(isVideoName("a.MKV"));
  assert.ok(!isVideoName("._a.mkv"));
  assert.ok(!isVideoName("a.txt"));
  assert.equal(qualityLabel(1600, 3840), "4K");
  assert.equal(qualityLabel(800, 1920), "1080p");
  assert.equal(qualityLabel(480, 854), "SD");
});

test("subtitles are matched to their film only", () => {
  assert.deepEqual(subtitleFor("Film.mkv", "Film.srt"), { label: "Subtitles" });
  assert.deepEqual(subtitleFor("Film.mkv", "Film.en.srt"), { label: "English" });
  assert.equal(subtitleFor("Film.mkv", "Film 2.srt"), null);
  assert.equal(subtitleFor("Film.mkv", "Filmography.srt"), null);
});

test("srt and vtt cues", async () => {
  const srt = "\uFEFF1\r\n00:00:01,000 --> 00:00:03,500\r\n<i>Hello</i> &amp; welcome\r\n\r\n2\r\n00:00:03,000 --> 00:00:05,000\r\nTwo\r\nlines\r\n";
  const cues = parseSubtitles(srt);
  assert.equal(cues.length, 2);
  assert.equal(cueAt(cues, 0.5), "");
  assert.equal(cueAt(cues, 2), "Hello & welcome");
  assert.equal(cueAt(cues, 3.2), "Hello & welcome\nTwo\nlines");
  assert.equal(cueAt(cues, 6), "");
  assert.deepEqual(parseSubtitles("WEBVTT\n\nid\n01:02.250 --> 01:04.000 line:80%\n<v Ann>Hi"), [{ start: 62.25, end: 64, text: "Hi" }]);
  const latin = new Blob([new Uint8Array([...Buffer.from("1\n00:00:01,000 --> 00:00:02,000\ncaf"), 0xe9])]);
  assert.equal((await readSubtitles(latin))[0]!.text, "café");
});
