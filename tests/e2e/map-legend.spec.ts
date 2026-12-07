import { expect, test } from "@playwright/test";
import { completeAdminMfa } from "./helpers/admin-mfa";

test("map legends stay compact, match markers, and show coverage on desktop and small mobile", async ({ page }, testInfo) => {
  test.skip(!process.env.E2E_SUPABASE_READY, "Requires isolated local fixtures.");
  test.setTimeout(90000);
  const width = testInfo.project.name === "mobile" ? 320 : 1440;
  await page.setViewportSize({ width, height: 900 });
  await page.goto("/login");
  await page.getByLabel("Work Email").fill(process.env.E2E_MARINA_EMAIL!);
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_MARINA_PASSWORD!);
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await completeAdminMfa(page);

  for (const [path, name] of [["/dashboard", "overview"], ["/dashboard/marina-map", "workspace"]]) {
    await page.goto(path);
    const legend = page.getByRole("list", { name: "Map status legend" });
    await expect(legend).toBeVisible();
    await expect(legend.getByRole("listitem")).toHaveText(["Available", "Reserved", "Occupied", "Unavailable"]);
    await expect(page.locator(".map-coverage")).toHaveText("12 of 12 mapped");
    await expect(page.locator(".map-coverage-pending")).toHaveCount(0);
    const result = await legend.evaluate(element => {
      const colors = [...element.querySelectorAll<HTMLElement>(".map-legend-swatch")].map(dot => getComputedStyle(dot).backgroundColor);
      const mismatches = ["available", "reserved", "occupied", "unavailable"].flatMap((status, index) =>
        [...document.querySelectorAll(`.map-berth-${status} .map-berth-hull`)].filter(marker => getComputedStyle(marker).fill !== colors[index]).map(() => status));
      const bounds = element.getBoundingClientRect();
      const items = [...element.children].map(item => item.getBoundingClientRect());
      return {
        colors, mismatches,
        rows: new Set(items.map(item => item.top)).size,
        contained: items.every(item => item.left >= bounds.left && item.right <= bounds.right),
        overflow: document.documentElement.scrollWidth > innerWidth,
        mapped: document.querySelectorAll(".map-berth").length,
      };
    });
    expect(new Set(result.colors).size).toBe(4);
    expect(result.mismatches).toEqual([]);
    expect(result.contained).toBe(true);
    expect(result.overflow).toBe(false);
    expect(result.mapped).toBe(12);
    expect(result.rows).toBe(width === 320 ? 2 : 1);
    await page.screenshot({ path: testInfo.outputPath(`${name}-${width}.png`), fullPage: true });
  }
});
