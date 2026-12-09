import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { completeAdminMfa } from "./helpers/admin-mfa";

test.use({ baseURL: "http://localhost:3000" });

test("shared calendars preserve dates, constraints, keyboard selection and mobile placement", async ({ page }, testInfo) => {
  test.setTimeout(90000);
  test.skip(!process.env.E2E_SUPABASE_READY, "Requires isolated local fixtures.");
  if (testInfo.project.name === "mobile") await page.setViewportSize({ width: 320, height: 800 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  if (!["localhost", "127.0.0.1"].includes(new URL(url).hostname)) throw new Error("Local database required.");
  const client = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
  const { data, error } = await client.auth.admin.generateLink({ type: "magiclink", email: "admin-a@berthio.test" });
  if (error) throw error;
  await page.goto(`/auth/confirm?type=magiclink&token_hash=${encodeURIComponent(data.properties.hashed_token)}&next=/dashboard/bookings/new`);
  await completeAdminMfa(page);
  const arrival = page.getByLabel("Arrival date", { exact: true });
  await arrival.fill("2028-02-29");
  await arrival.press("ArrowDown");
  let calendar = page.getByRole("dialog", { name: /^Arrival date calendar:/ });
  const leapDay = calendar.locator('[data-date="2028-02-29"]');
  await expect(leapDay).toBeFocused();
  await leapDay.press("Shift+PageDown");
  await expect(calendar.locator('[data-date="2029-02-28"]')).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(arrival).toHaveValue("2029-02-28");
  await page.getByLabel("Departure date", { exact: true }).fill("2029-03-02");
  expect(await page.locator("form").filter({ has: arrival }).evaluate(form => Object.fromEntries(new FormData(form as HTMLFormElement)))).toMatchObject({
    arrivalDate: "2029-02-28", departureDate: "2029-03-02",
  });

  await page.goto("/dashboard/settings/pricing");
  await page.locator('[aria-labelledby="pricing-seasons-heading"] summary').first().click();
  const starts = page.getByLabel("Starts on", { exact: true }).first();
  const original = await starts.inputValue();
  await starts.press("ArrowDown");
  calendar = page.getByRole("dialog", { name: /^Starts on calendar:/ });
  await expect(calendar.locator(`[data-date="${original}"]`)).toHaveAttribute("data-selected", "true");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  const changed = await starts.inputValue();
  expect(changed).not.toBe(original);
  const pricing = JSON.parse(await page.locator('input[name="configuration"]').inputValue());
  expect(pricing.seasons[0].startsOn).toBe(changed);
  const ends = page.getByLabel("Ends on (exclusive)", { exact: true }).first();
  await ends.fill(changed);
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByText("Review the highlighted settings.", { exact: true })).toBeVisible();
  await expect(page.locator(".field-error").filter({ hasText: /invalid name or/ })).toBeVisible();
  await expect(ends).toHaveValue(changed);
  await page.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(starts).toHaveValue(original);

  await page.goto("/dashboard/bookings");
  await page.locator("summary").filter({ hasText: "Date range" }).click();
  const from = page.getByLabel("Stay from", { exact: true });
  const to = page.getByLabel("Stay through", { exact: true });
  await from.fill("2028-05-10");
  await to.fill("2028-05-15");
  await to.press("ArrowDown");
  calendar = page.getByRole("dialog", { name: /^Stay through calendar:/ });
  await expect(calendar.locator('[data-date="2028-05-09"]')).toBeDisabled();
  const bounds = await calendar.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.screenshot({ path: testInfo.outputPath("shared-calendar.png"), fullPage: true });
  await page.keyboard.press("Escape");
  await from.press("ArrowDown");
  calendar = page.getByRole("dialog", { name: /^Stay from calendar:/ });
  await expect(calendar.locator('[data-date="2028-05-16"]')).toBeDisabled();
  await expect(calendar.getByRole("button", { name: "Next month" })).toBeDisabled();
  await calendar.getByRole("button", { name: "Clear date" }).click();
  await expect(from).toHaveValue("");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  for (const [path, label, disclosure] of [
    ["/dashboard/audit", "From date", ""],
    ["/dashboard/payments", "From", "Date:"],
    ["/dashboard/settings/cancellation-policy", "Arrival date", ""],
  ]) {
    await page.goto(path);
    if (disclosure) await page.locator("summary").filter({ hasText: disclosure }).click();
    const field = page.getByLabel(label, { exact: true });
    await field.fill("2028-03-26");
    await field.press("ArrowDown");
    const popup = page.getByRole("dialog");
    await expect(popup.locator('[data-date="2028-03-26"]')).toBeFocused();
    const position = await popup.boundingBox();
    expect(position!.x).toBeGreaterThanOrEqual(0);
    expect(position!.x + position!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await expect(field).toHaveValue("2028-03-27");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});
