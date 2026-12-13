import { test, expect } from "@playwright/test";
import path from "node:path";

const CLIP = path.join(__dirname, "fixtures", "clip.webm");
const shots = process.env.SHOTS_DIR;

test("zoom view: video fills the screen, chat beside it, voice controls stay usable", async ({ browser, request }) => {
  const { roomId } = await (await request.post("http://localhost:8787/rooms", { data: { name: "Zoom test" } })).json();
  const a = await (await browser.newContext()).newPage();
  const b = await (await browser.newContext()).newPage();
  for (const [p, n] of [[a, "Ana"], [b, "Ben"]] as const) {
    await p.goto(`/r/${roomId}`);
    await p.getByPlaceholder("How friends see you").fill(n);
    await p.getByRole("button", { name: "Join room" }).click();
    await expect(p.getByTestId("dock")).toBeVisible({ timeout: 15_000 });
  }
  await a.getByTestId("queue").click();
  await a.locator('label:has-text("Watch a file in sync") input[type=file]').setInputFiles(CLIP);
  await a.getByRole("button", { name: "Close panel" }).click();

  // Enter Zoom from the player controls.
  await a.getByTestId("player").hover();
  await a.getByTestId("zoom").click();
  await expect(a.getByTestId("zoom-bar")).toBeVisible();
  await expect(a.getByTestId("dock")).toHaveCount(0);
  await expect(a.getByTestId("panel")).toBeVisible(); // chat opens beside the video on wide screens

  const vw = a.viewportSize()!.width;
  // let the expand animation settle
  await expect.poll(async () => (await a.getByTestId("stage").boundingBox())!.x, { timeout: 3000 }).toBeLessThan(2);
  await a.waitForTimeout(600);
  const stage = (await a.getByTestId("stage").boundingBox())!;
  const panel = (await a.getByTestId("panel").boundingBox())!;
  expect(stage.width).toBeGreaterThan(vw - 400);
  expect(stage.x + stage.width).toBeLessThanOrEqual(panel.x + 1); // side by side, chat doesn't cover the film

  // Chat works inside Zoom.
  await b.getByTestId("chat").click();
  await b.getByTestId("chat-input").fill("zoom looks great");
  await b.getByTestId("chat-input").press("Enter");
  await expect(a.getByTestId("chat-list")).toContainText("zoom looks great");

  // Voice controls from the Zoom bar.
  await a.getByTestId("zoom-mic").click();
  await expect(a.getByRole("button", { name: /Mute \(M\)|Unmute \(M\)/ })).toBeVisible();
  if (shots) {
    await a.waitForTimeout(500);
    await a.screenshot({ path: `${shots}/zoom.png` });
  }

  // Closing chat gives the film the full width.
  await a.getByTestId("zoom-chat").click();
  await expect(a.getByTestId("panel")).toHaveCount(0);
  await expect.poll(async () => (await a.getByTestId("stage").boundingBox())!.width, { timeout: 3000 }).toBeGreaterThan(vw - 4);
  if (shots) await a.screenshot({ path: `${shots}/zoom-nochat.png` });

  // Esc leaves Zoom; the regular room comes back.
  await a.keyboard.press("Escape");
  await expect(a.getByTestId("dock")).toBeVisible();
  await expect(a.getByTestId("zoom-bar")).toHaveCount(0);
});
