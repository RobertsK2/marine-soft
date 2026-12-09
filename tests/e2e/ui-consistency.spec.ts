import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { completeAdminMfa } from "./helpers/admin-mfa";

test.use({ baseURL: "http://localhost:3000" });

test("shared typography and spacing remain readable across page groups and viewport widths", async ({ page }, testInfo) => {
  test.setTimeout(240000);
  test.skip(!process.env.E2E_SUPABASE_READY, "Requires isolated local fixtures.");
  const widths = testInfo.project.name === "mobile" ? [390, 320] : [1440, 1024, 768];
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  if (!["localhost", "127.0.0.1"].includes(new URL(url).hostname)) throw new Error("Local fixtures required.");
  const client = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });

  async function inspect(name: string, width: number) {
    if (name === "unsaved-dialog") await expect(page.getByRole("dialog", { name: "Unsaved changes" })).toBeVisible();
    else await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const issues = await page.evaluate(() => {
      const family = getComputedStyle(document.body).fontFamily;
      return [...document.querySelectorAll<HTMLElement>("h1,h2,h3,p,label,small,button,input,select,textarea,th,td,summary,code")]
        .filter(element => {
          const box = element.getBoundingClientRect();
          return box.width > 4 && box.height > 4 && getComputedStyle(element).visibility === "visible";
        })
        .flatMap(element => {
          const style = getComputedStyle(element);
          const label = `${element.tagName} ${element.textContent?.trim().slice(0, 40)}`;
          return [
            ...(style.fontFamily !== family ? [`${label}: different font ${style.fontFamily}`] : []),
            ...(parseFloat(style.fontSize) < 12 ? [`${label}: ${style.fontSize}`] : []),
          ];
        });
    });
    expect(issues, `${name} at ${width}px`).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath(`${name}-${width}.png`), fullPage: true });
  }

  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    for (const [path, name] of [["/login", "login"], ["/forgot-password", "recovery"], ["/marina/marina-a", "guest"]]) {
      await page.goto(path);
      await inspect(name, width);
    }
  }
  const { data, error } = await client.auth.admin.generateLink({ type: "magiclink", email: "admin-a@berthio.test" });
  if (error) throw error;
  await page.goto(`/auth/confirm?type=magiclink&token_hash=${encodeURIComponent(data.properties.hashed_token)}&next=/dashboard`);
  await completeAdminMfa(page);
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    for (const [path, name] of [
      ["/dashboard", "overview"],
      ["/dashboard/bookings", "bookings"],
      ["/dashboard/bookings/new", "booking-form"],
      ["/dashboard/berths", "berths"],
      ["/dashboard/berths/new", "berth-form"],
      ["/dashboard/berths/import", "berth-import"],
      ["/dashboard/marina-map", "map"],
      ["/dashboard/payments", "payments"],
      ["/dashboard/settings", "settings"],
      ["/dashboard/settings/general", "profile"],
      ["/dashboard/settings/pricing", "pricing"],
      ["/dashboard/settings/cancellation-policy", "cancellation"],
      ["/dashboard/settings/integrations", "integrations"],
      ["/dashboard/settings/publishing", "publishing"],
      ["/dashboard/audit", "audit"],
    ]) {
      await page.goto(path);
      await inspect(name, width);
      if (name === "berths" || name === "bookings") {
        const detailPath = await page.locator(`a[href^="/dashboard/${name}/"]`).evaluateAll(links =>
          links.map(link => link.getAttribute("href")!).find(href => /\/[0-9a-f-]{36}$/.test(href)));
        expect(detailPath).toBeTruthy();
        await page.goto(detailPath!);
        await inspect(`${name}-detail`, width);
        if (name === "berths") {
          await page.goto(`${detailPath}/edit`);
          await inspect("berth-edit", width);
        }
      }
      if (name === "booking-form") {
        await expect(page.getByLabel("Arrival date", { exact: true })).toBeEnabled();
        if (width <= 390) {
          const dateBox = await page.getByLabel("Arrival date", { exact: true }).boundingBox();
          const timeBox = await page.getByLabel("ETA", { exact: true }).boundingBox();
          expect(timeBox!.y).toBeGreaterThanOrEqual(dateBox!.y + dateBox!.height);
        }
        await page.getByLabel("Arrival date", { exact: true }).press("ArrowDown");
        await expect(page.getByRole("dialog")).toBeVisible();
        await inspect("calendar", width);
        await page.keyboard.press("Escape");
      }
      if (name === "pricing") {
        await page.getByLabel("VAT percentage (%)").fill("101");
        await page.getByRole("button", { name: "Save changes", exact: true }).click();
        await expect(page.getByText("Review the highlighted settings.")).toBeVisible();
        await page.getByRole("link", { name: /Back to Settings/ }).click();
        await expect(page.getByRole("dialog", { name: "Unsaved changes" })).toBeVisible();
        await inspect("unsaved-dialog", width);
        await page.getByRole("button", { name: "Discard changes", exact: true }).click();
      }
    }
  }
});
