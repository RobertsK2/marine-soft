import { completeAdminMfa } from "./helpers/admin-mfa";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

test.use({ baseURL: "http://localhost:3000" });

test("pricing rows, percentage conversion, save version and responsive layout", async ({ page }, testInfo) => {
  test.setTimeout(90000);
  test.skip(!process.env.SUPABASE_SECRET_KEY, "Requires local Supabase fixtures.");
  if (testInfo.project.name === "mobile") await page.setViewportSize({ width: 320, height: 800 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  if (!["localhost", "127.0.0.1"].includes(new URL(url).hostname)) throw new Error("Local test database required.");
  const service = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  const result = await service.auth.admin.generateLink({ type: "magiclink", email: "admin-a@berthio.test" });
  if (result.error) throw new Error("Local test sign-in failed.");
  await page.goto(`/auth/confirm?type=magiclink&token_hash=${encodeURIComponent(result.data.properties.hashed_token)}&next=/dashboard/settings/pricing`);
  await completeAdminMfa(page);
  await expect(page.getByRole("heading", { name: "Pricing", exact: true })).toBeVisible();
  await expect(page.locator(".pricing-save-bar")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("pricing-clean.png"), fullPage: true });
  await expect(page.locator(".pricing-config-form h2")).toHaveText(["Seasonal pricing and berth rates", "VAT and required fees", "Accepted payment methods"]);
  const payload = page.locator('input[name="configuration"]');
  const original = JSON.parse(await payload.inputValue());
  await page.getByRole("button", { name: "Add season", exact: true }).click();
  const season = page.locator('[aria-labelledby="pricing-seasons-heading"] details').last();
  await season.getByLabel("Name", { exact: true }).fill("Test season");
  await expect(season.getByLabel("Starts on", { exact: true })).toBeVisible();
  await season.getByRole("button", { name: "Remove season", exact: true }).click();
  await page.getByRole("button", { name: "Add Fee", exact: true }).click();
  const fee = page.locator('[aria-labelledby="pricing-fees-heading"] details').last();
  await fee.getByLabel("Fee name").fill("Test fee");
  await expect(fee.getByLabel("Fee type")).toBeVisible();
  await fee.getByRole("button", { name: /Remove mandatory fee/ }).click();
  expect(JSON.parse(await payload.inputValue())).toEqual(original);
  const rate = page.getByLabel("VAT percentage (%)");
  await rate.fill("21.25");
  expect(JSON.parse(await payload.inputValue()).taxRateBps).toBe(2125);
  await rate.fill(String(original.taxRateBps / 100));
  const save = page.getByRole("button", { name: "Save changes", exact: true });
  await expect(save).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Discard", exact: true })).toHaveCount(0);
  await rate.fill("19.75");
  await expect(save).toBeVisible();
  await expect(page.locator(".pricing-save-bar")).toBeVisible();
  await page.getByRole("button", { name: "Discard", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(save).toBeFocused();
  expect(await save.evaluate(element => getComputedStyle(element).outlineStyle)).not.toBe("none");
  await page.screenshot({ path: testInfo.outputPath("pricing-dirty.png"), fullPage: true });
  expect(await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(true);
  if (testInfo.project.name === "chromium") {
    const desktop = page.viewportSize()!;
    await page.setViewportSize({ width: 820, height: 900 });
    await expect(save).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.setViewportSize(desktop);
  }
  await page.getByRole("navigation", { name: "Marina administration" }).getByRole("link", { name: "Overview" }).click();
  const dialog = page.getByRole("dialog", { name: "Unsaved changes" });
  await dialog.getByRole("button", { name: "Stay on page" }).click();
  await expect(rate).toHaveValue("19.75");
  await page.route("**/dashboard/settings/pricing", async route => {
    if (route.request().method() === "POST") await new Promise(resolve => setTimeout(resolve, 750));
    await route.continue();
  });
  await save.click();
  await expect(page.getByRole("button", { name: "Saving…" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Discard", exact: true })).toBeDisabled();
  const saved = page.locator(".pricing-config-form").getByRole("status").filter({ hasText: "Changes saved" });
  await expect(saved).toBeVisible();
  await expect(saved).toHaveCSS("border-top-width", "0px");
  await expect(save).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("pricing-saved.png"), fullPage: true });
  await expect(saved).toHaveCount(0, { timeout: 6000 });
  await page.unroute("**/dashboard/settings/pricing");
  await rate.fill("101");
  await save.click();
  await expect(page.getByText("Review the highlighted settings.")).toBeVisible();
  await expect(page.locator(".field-error").filter({ hasText: /VAT/ })).toBeVisible();
  await expect(rate).toHaveValue("101");
  await page.screenshot({ path: testInfo.outputPath("pricing-validation.png"), fullPage: true });
  await rate.fill("12");
  await page.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(rate).toHaveValue("19.75");
  await rate.fill(String(original.taxRateBps / 100));
  await save.click();
  await expect(save).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Discard", exact: true })).toHaveCount(0);
  const originalMethods = await service.from("marinas").select("accepts_online_payment,accepts_pay_at_marina").eq("id", "d1000000-0000-4000-8000-000000000001").single();
  expect(originalMethods.error).toBeNull();
  try {
    const allow = page.getByRole("switch", { name: "Allow Pay at Marina" });
    const online = page.getByRole("switch", { name: "Pay Online", exact: true });
    await expect(allow).toBeVisible();
    await expect(allow).toHaveAccessibleDescription("Allow guests to book online and pay directly at the marina.");
    await expect(online).toHaveAccessibleDescription("Allow guests to pay online when booking.");
    const onlineBounds = await online.boundingBox();
    const marinaBounds = await allow.boundingBox();
    expect(onlineBounds).not.toBeNull();
    expect(marinaBounds).not.toBeNull();
    expect(onlineBounds!.x).toBe(marinaBounds!.x);
    expect(onlineBounds!.width).toBe(marinaBounds!.width);
    expect(onlineBounds!.height).toBe(marinaBounds!.height);
    await online.uncheck();
    await allow.uncheck();
    await save.click();
    const paymentMethodsForm = page.locator("form").filter({ has: save });
    await expect(paymentMethodsForm.getByRole("alert")).toHaveText("Keep at least one payment method enabled.");
    await online.check();
    await allow.setChecked(!originalMethods.data!.accepts_pay_at_marina);
    await save.click();
    await expect.poll(async () => {
      const saved = await service.from("marinas").select("accepts_pay_at_marina").eq("id", "d1000000-0000-4000-8000-000000000001").single();
      expect(saved.error).toBeNull();
      return saved.data?.accepts_pay_at_marina;
    }).toBe(!originalMethods.data!.accepts_pay_at_marina);
    await page.reload();
    if (originalMethods.data!.accepts_pay_at_marina) await expect(allow).not.toBeChecked();
    else await expect(allow).toBeChecked();
    expect(JSON.parse(await payload.inputValue())).toEqual(original);
  } finally {
    const restored = await service.from("marinas").update(originalMethods.data!).eq("id", "d1000000-0000-4000-8000-000000000001");
    expect(restored.error).toBeNull();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.reload();
  await expect(rate).toBeVisible();
  // Both tabs submit the same version. Only one transaction may win.
  const second = await page.context().newPage();
  try {
    await second.goto("/dashboard/settings/pricing");
    const competingRate = second.getByLabel("VAT percentage (%)");
    await rate.fill("13.25");
    await competingRate.fill("17.25");
    await Promise.all([page, second].map(async tab => {
      await expect(tab.getByText("Unsaved changes", { exact: true }).filter({ visible: true })).toBeVisible();
      const response = tab.waitForResponse(response => response.request().method() === "POST"
        && new URL(response.url()).pathname === "/dashboard/settings/pricing");
      await tab.getByRole("button", { name: "Save changes" }).click();
      expect((await response).ok()).toBe(true);
    }));
    await expect.poll(async () => (await Promise.all([page, second].map(tab =>
      tab.getByText("Changes saved", { exact: true }).isVisible()))).filter(Boolean).length).toBe(1);
    const winner = await page.getByText("Changes saved", { exact: true }).isVisible() ? page : second;
    const loser = winner === page ? second : page;
    await expect(loser.locator(".pricing-config-form").getByRole("alert")).toContainText("Settings changed");
    await expect(loser.getByLabel("VAT percentage (%)")).toHaveValue(loser === page ? "13.25" : "17.25");
    await loser.getByRole("link", { name: /Back to Settings/ }).click();
    await loser.getByRole("button", { name: "Discard changes", exact: true }).click();
    await expect(loser).toHaveURL(/\/dashboard\/settings$/);
    await winner.getByLabel("VAT percentage (%)").fill(String(original.taxRateBps / 100));
    await winner.getByRole("button", { name: "Save changes" }).click();
    await expect(winner.getByText("Changes saved", { exact: true })).toBeVisible();
  } finally {
    await second.close();
  }
  await page.screenshot({ path: testInfo.outputPath("pricing-settings.png"), fullPage: true });
});
