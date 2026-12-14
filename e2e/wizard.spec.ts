import { test, expect } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

test("first launch: setup wizard saves identity and connection choice", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("setup")).toBeVisible({ timeout: 6000 });
  await page.getByTestId("setup-next").click(); // Get started
  await page.getByPlaceholder("Your name").fill("Priya");
  await page.getByRole("button", { name: "Avatar 🦊" }).click();
  await page.getByTestId("setup-next").click(); // → Devices
  await expect(page.getByText("Check your devices")).toBeVisible();
  await page.getByRole("button", { name: "Test" }).click();
  await expect(page.getByText("Microphone")).toBeVisible();
  await page.getByTestId("setup-next").click(); // → Connection
  await expect(page.getByText("How will friends join?")).toBeVisible();
  await page.getByTestId("setup-next").click(); // → Ready
  await expect(page.getByText("You're all set, Priya")).toBeVisible();
  await page.getByTestId("setup-next").click();
  await expect(page.getByTestId("setup")).toHaveCount(0);
  const prefs = await page.evaluate(() => JSON.parse(localStorage.getItem("ah.prefs.v1")!));
  expect(prefs).toMatchObject({ name: "Priya", avatar: "🦊", onboarded: true, connection: "internet" });
  await page.reload();
  await page.waitForTimeout(800);
  await expect(page.getByTestId("setup")).toHaveCount(0);
});
