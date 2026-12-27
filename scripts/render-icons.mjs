import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome" });
const p = await b.newPage();
const svg = (await import("fs")).readFileSync(new URL("../apps/web/public/icon.svg", import.meta.url),"utf8");
for (const s of [512,180]) {
  await p.setViewportSize({ width: s, height: s });
  await p.setContent(`<body style="margin:0;background:#080A10">${svg.replace("<svg ", `<svg width="${s}" height="${s}" `)}</body>`);
  await p.screenshot({ path: fileURLToPath(new URL(`../apps/web/public/${s===512?"icon-512":"apple-touch-icon"}.png`, import.meta.url)) });
}
await b.close();
