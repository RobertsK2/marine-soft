import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { completeAdminMfa } from "./helpers/admin-mfa";

const marinaA = "d1000000-0000-4000-8000-000000000001";
const rehearsalPath = "/dashboard/bookings/new?mode=test";

test.use({ trace: "off", screenshot: "off", video: "off" });
test.skip(!process.env.E2E_SUPABASE_READY, "Requires isolated local Supabase fixtures.");

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Work Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_MARINA_PASSWORD!);
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await completeAdminMfa(page);
}

function futureDate(days: number) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

async function fillRehearsal(page: Page, length: string) {
  await page.getByLabel("Arrival date", { exact: true }).fill(futureDate(20));
  await page.getByLabel("Departure date", { exact: true }).fill(futureDate(22));
  await page.getByLabel("Length (m)").fill(length);
  await page.getByLabel("Beam (m)").fill("2");
  await page.getByLabel("Draft (m)").fill("1");
}

test("pilot admin can confirm setup, rehearse safely, and restore the checklist", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  if (testInfo.project.name === "mobile") await page.setViewportSize({ width: 320, height: 800 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  if (!["localhost", "127.0.0.1"].includes(new URL(url).hostname)) throw new Error("Local database required.");
  const db = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
  const liveTables = ["bookings", "booking_holds", "booking_payment_balances", "booking_payments", "booking_offline_payments", "notification_outbox"];
  const liveCounts = () => Promise.all(liveTables.map(async (table) => {
    const { count, error } = await db.from(table).select("id", { head: true, count: "exact" }).eq("marina_id", marinaA);
    if (error) throw error;
    return count;
  }));
  const readProgress = () => db.from("marina_onboarding").select("*").eq("marina_id", marinaA).maybeSingle();
  const progress = await readProgress();
  expect(progress.error).toBeNull();
  expect(progress.data?.rehearsal_id ?? null).toBeNull();

  await db.from("marina_onboarding").update({ pricing_reviewed_at: null, pricing_reviewed_by: null, payments_reviewed_at: null, payments_reviewed_by: null }).eq("marina_id", marinaA);
  try {
    await signIn(page, process.env.E2E_MARINA_EMAIL!);
    const sidebar = page.getByRole("banner").filter({ has: page.getByRole("navigation", { name: "Marina administration" }) });
    const trigger = sidebar.getByRole("button", { name: "Marina setup" });
    const setup = page.getByRole("dialog", { name: "Marina setup" });
    await expect(trigger).toContainText("2/5");
    await expect(setup).toHaveCount(0);
    await trigger.click();
    await expect(setup.getByText("2 of 5 completed")).toBeVisible();
    await expect(setup.getByRole("listitem")).toHaveCount(5);
    await expect(setup.getByRole("link", { name: "Marina profile Completed" })).toHaveAttribute("href", "/dashboard/settings/general");
    await expect(setup.getByRole("link", { name: "Berths configured Completed" })).toHaveAttribute("href", "/dashboard/berths");
    await expect(setup).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(setup).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await trigger.click();

    await setup.getByRole("link", { name: /^Review pricing/ }).click();
    await expect(setup).toHaveCount(0);
    const vat = page.getByLabel("VAT percentage (%)");
    const initialVat = await vat.inputValue();
    await vat.fill(initialVat === "1" ? "2" : "1");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(trigger).toContainText("4/5");
    await trigger.click();

    await setup.getByRole("button", { name: "Dismiss checklist" }).click();
    await expect(trigger).toHaveCount(0);
    await page.reload();
    await page.getByRole("button", { name: "Show setup checklist" }).click();
    await expect(trigger).toContainText("4/5");
    const before = await liveCounts();
    await trigger.click();
    await setup.getByRole("link", { name: /^Create your first test booking/ }).click();
    await expect(page.getByRole("heading", { name: "Create test booking", exact: true })).toBeVisible();
    await expect(page.getByLabel("Customer name")).toHaveCount(0);
    await expect(page.getByLabel(/Booking total/)).toHaveCount(0);
    await fillRehearsal(page, "1000");
    await page.getByRole("button", { name: "Create test booking" }).click();
    await expect(page.getByText("No suitable capacity is available for these dates and vessel dimensions.")).toBeVisible();
    expect((await readProgress()).data?.rehearsal_id).toBeNull();

    const second = await page.context().newPage();
    try {
      await second.goto(rehearsalPath);
      await Promise.all([fillRehearsal(page, "7"), fillRehearsal(second, "7")]);
      await Promise.all([page, second].map((tab) => tab.getByRole("button", { name: "Create test booking" }).click()));
      for (const tab of [page, second]) {
        await expect(tab.getByText("Test booking completed. No capacity was reserved.")).toBeVisible();
        await expect(tab.getByRole("button", { name: "Marina setup", exact: true })).toHaveCount(0);
      }
    } finally {
      await second.close();
    }
    const saved = await readProgress();
    expect(saved.error).toBeNull();
    expect(saved.data?.rehearsal_id).toMatch(/^[\da-f-]{36}$/);
    await page.reload();
    await expect(page.getByText("Test booking completed. No capacity was reserved.")).toBeVisible();
    expect((await readProgress()).data?.rehearsal_id).toBe(saved.data?.rehearsal_id);
    expect(await liveCounts()).toEqual(before);
    await page.getByRole("link", { name: "Return to Dashboard" }).click();
    await expect(trigger).toHaveCount(0);
    await page.goto("/dashboard/settings");
    const review = page.locator("details").filter({ hasText: "Marina setup" });
    await review.locator("summary").click();
    await expect(review).toContainText("5 of 5 completed");
    await expect(review.getByRole("listitem")).toHaveCount(5);
    await expect(trigger).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("completed-setup-settings.png"), fullPage: true });
    await page.reload();
    await expect(trigger).toHaveCount(0);
    await page.getByRole("button", { name: /Log out/i }).click();
    await signIn(page, process.env.E2E_MARINA_EMAIL!);
    await expect(page.getByRole("heading", { name: "Overview", exact: true })).toBeVisible();
    await expect(trigger).toHaveCount(0);

    await page.getByRole("button", { name: /Log out/i }).click();
    await signIn(page, "admin-b@berthio.test");
    await expect(trigger).toBeVisible();
    await expect(trigger).not.toContainText("5/5");
    await page.getByRole("button", { name: /Log out/i }).click();
    await signIn(page, process.env.E2E_MARINA_EMAIL!);
    await expect(trigger).toHaveCount(0);

    await page.goto("/dashboard/settings/pricing");
    await vat.fill(initialVat);
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Changes saved")).toBeVisible();
    expect((await readProgress()).data?.pricing_reviewed_at).toBe(saved.data?.pricing_reviewed_at);
    expect((await readProgress()).data?.payments_reviewed_at).toBe(saved.data?.payments_reviewed_at);
  } finally {
    // Preserve the fixture for the other browser project.
    const { error } = await db.from("marina_onboarding").update({
      pricing_reviewed_at: null, pricing_reviewed_by: null, payments_reviewed_at: null, payments_reviewed_by: null,
      dismissed_at: null, rehearsal_id: null, rehearsal_created_at: null, rehearsal_created_by: null, rehearsal_stay: null,
    }).eq("marina_id", marinaA);
    expect(error).toBeNull();
  }
});

test("staff cannot see the checklist or enter rehearsal mode", async ({ page }) => {
  await signIn(page, process.env.E2E_MARINA_STAFF_EMAIL!);
  await expect(page.getByRole("heading", { name: "Overview", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Marina setup" })).toHaveCount(0);
  await page.goto(rehearsalPath);
  await expect(page.getByRole("heading", { name: "404" })).toBeVisible();
  await page.goto("/dashboard/bookings/new");
  await expect(page.getByRole("heading", { name: "Create manual booking" })).toBeVisible();
});
