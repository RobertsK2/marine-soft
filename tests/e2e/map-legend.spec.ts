import { expect, test } from "@playwright/test";
import { completeAdminMfa } from "./helpers/admin-mfa";
import { localMarinaDatabase, PILOT_MARINA_ID } from "./helpers/marina-fixtures";
import { PILOT_BERTH_LAYOUT } from "../../src/domain/marina-map/pilot-layout";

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

  const db = localMarinaDatabase();
  const unmappedId = crypto.randomUUID();
  try {
    const added = await db.from("berths").insert({
      id: unmappedId, marina_id: PILOT_MARINA_ID, code: `MAP-${unmappedId.slice(0, 8)}`,
      zone: "Legend test", max_length_m: 8, max_beam_m: 3, max_draft_m: 1.5, status: "blocked",
    });
    expect(added.error).toBeNull();
    const inventory = await db.from("berths").select("id").eq("marina_id", PILOT_MARINA_ID);
    expect(inventory.error).toBeNull();
    const inventoryIds = inventory.data!.map(({ id }) => id);
    const mappedIds = PILOT_BERTH_LAYOUT.map(({ berthId }) => berthId).sort();
    const otherIds = inventoryIds.filter((id) => !mappedIds.some((mappedId) => mappedId === id));
    expect(inventoryIds).toEqual(expect.arrayContaining(mappedIds));
    expect(otherIds).toContain(unmappedId);

    for (const [path, name] of [["/dashboard", "overview"], ["/dashboard/marina-map", "workspace"]]) {
      await page.goto(path);
      const legend = page.getByRole("list", { name: "Map status legend" });
      await expect(legend).toBeVisible();
      await expect(legend.getByRole("listitem")).toHaveText(["Available", "Reserved", "Occupied", "Unavailable"]);
      await expect(page.locator(".map-coverage").getByText(`${mappedIds.length} of ${inventoryIds.length} mapped`, { exact: true })).toBeVisible();
      await expect(page.locator(".map-coverage-pending")).toHaveText(`${otherIds.length} awaiting geometry`);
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
          mappedIds: [...document.querySelectorAll(".map-berth")].map(marker => marker.getAttribute("data-berth-id")).sort(),
        };
      });
      expect(new Set(result.colors).size).toBe(4);
      expect(result.mismatches).toEqual([]);
      expect(result.contained).toBe(true);
      expect(result.overflow).toBe(false);
      expect(result.mappedIds).toEqual(mappedIds);
      expect(result.rows).toBe(width === 320 ? 2 : 1);
      await page.screenshot({ path: testInfo.outputPath(`${name}-${width}.png`), fullPage: true });
    }
  } finally {
    expect((await db.from("berths").delete().eq("marina_id", PILOT_MARINA_ID).eq("id", unmappedId)).error).toBeNull();
  }
});
