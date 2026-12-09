import { completeAdminMfa, totp } from "./helpers/admin-mfa";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { shiftCalendarDay } from "../../src/components/date-picker/calendar-model";
import { futureMarinaStay, localMarinaDatabase, PILOT_MARINA_ID } from "./helpers/marina-fixtures";

const publicPricingPath = "/marina/e2e-pricing-marina";

function publicPricingDate(offset: number) {
  const boundary = process.env.E2E_PUBLIC_PRICING_BOUNDARY;
  if (!boundary) throw new Error("The local public pricing fixture is required.");
  return shiftCalendarDay(boundary, offset);
}

async function expectBerthPanelToFit(page: Page, panel: Locator, widths: number[]) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    const dimensions = panel.getByLabel("Vessel dimensions");
    const settings = panel.getByLabel("Assignment settings");
    await expect(dimensions.locator("dd")).toHaveCount(3);
    await expect(dimensions.getByText("Maximum draft")).toBeVisible();
    await expect(settings.getByText("Assignment priority")).toBeVisible();
    await expect(settings.getByText("Smaller vessels")).toBeVisible();
    const status = panel.getByLabel("Operational status");
    const update = panel.getByRole("button", { name: "Update status" });
    await expect(status).toBeVisible();
    await expect(update).toBeVisible();
    expect((await status.boundingBox())?.height).toBe((await update.boundingBox())?.height);
    await expect(panel.getByRole("link", { name: "Open full berth record" })).toBeVisible();
    expect(await panel.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return bounds.left >= 0 && bounds.right <= innerWidth &&
        element.scrollWidth <= element.clientWidth && document.documentElement.scrollWidth <= innerWidth;
    }), `Berth panel fits at ${width}px`).toBe(true);
  }
}

test("root redirects to the existing sign-in page", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Sign in to Berthio" })).toBeVisible();
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
});

test.describe("public marina page", () => {
  test.skip(
    !process.env.E2E_SUPABASE_READY,
    "Requires the seeded local Supabase stack.",
  );

  test("published marina data is available without admin controls", async ({ page }) => {
    await page.goto("/marina/marina-a");
    await expect(page.getByRole("heading", { name: "Book your stay at Marina A", level: 1 })).toBeVisible();
    await expect(
      page.getByText("Arrival times in Europe/Riga", { exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Check Availability", exact: true })).toBeVisible();
    await expect(page.getByRole("img", { name: "Marina A marina map preview" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /dashboard|admin/i })).toHaveCount(0);
  });

  test("unpublished and unknown marina slugs return not found", async ({ page }) => {
    await page.goto("/marina/marina-b");
    await expect(page.locator("body")).toContainText("404");

    await page.goto("/marina/not-a-marina");
    await expect(page.locator("body")).toContainText("404");
  });

  test("booking search validates and preserves a clean timezone-aware request", async ({ page }, testInfo) => {
    await page.goto(`${publicPricingPath}#booking-entry`);
    await page.getByRole("textbox", { name: "Arrival date", exact: true }).fill(publicPricingDate(-6));
    await page.getByRole("textbox", { name: "Departure date", exact: true }).fill(publicPricingDate(-3));
    await page.getByRole("radio", { name: /Afternoon/ }).check();
    await page.getByLabel("Vessel name").fill("Test Aurora");
    await page.getByLabel("Length").fill("12.5");
    await page.getByLabel("Beam").fill("3.8");
    await page.getByLabel("Draft").fill("2.1");
    await page.getByRole("button", { name: "Check Availability" }).click();

    await expect(page).toHaveURL(/arrivalDate=.*&departureDate=.*&etaWindow=afternoon/);
    await expect(page.getByRole("status")).toContainText("Suitable berth available");
    await expect(page.getByRole("status")).toContainText("3 nights");
    await expect(page.getByRole("status")).toContainText("No booking has been created");
    const quote = page.getByRole("region", { name: "Price breakdown", exact: true });
    await expect(quote).toHaveAttribute("data-price-total-minor", "15344");
    await expect(quote).toContainText("Baltic high season");
    await expect(quote).toContainText("Harbour administration");
    await expect(quote).toContainText("Tax / VAT 21%");
    await expect(quote).toContainText("€153.44");
    await expect(page.getByLabel("Vessel name")).toHaveValue("Test Aurora");
    if (testInfo.project.name === "mobile") {
      await expect(page.getByText("Arrival preference: afternoon. Exact arrival time can be updated later.", { exact: true })).toBeVisible();
    } else {
      await expect(page.getByText("Arrival times in Europe/Riga", { exact: true })).toBeVisible();
    }
  });

  test("public availability returns a safe no-fit result and ignores browser marina ids", async ({ page }) => {
    const today = new Date();
    const arrival = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 30));
    const departure = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 33));
    const isoDate = (value: Date) => value.toISOString().slice(0, 10);
    const query = new URLSearchParams({
      arrivalDate: isoDate(arrival),
      departureDate: isoDate(departure),
      eta: "14:30",
      etd: "10:00",
      marinaId: "e1000000-0000-4000-8000-000000000002",
      vesselBeamM: "20",
      vesselDraftM: "10",
      vesselLengthM: "99",
      vesselName: "Oversize Test",
    });

    await page.goto(`/marina/marina-a?${query.toString()}#booking-entry`);
    const result = page.locator("[data-availability='no_suitable_berth']");
    await expect(result).toContainText("Unavailable — vessel does not fit");
    await expect(result).not.toContainText(/d5000000|BK-|A-01|berth id|booking id|price/i);
    await expect(page.locator("[data-berth-id]")).toHaveCount(0);
    await expect(page.locator("[data-price-total-minor]")).toHaveCount(0);
  });

  test("public pricing applies each seasonal nightly rate across a boundary", async ({ page }) => {
    const query = new URLSearchParams({
      arrivalDate: publicPricingDate(-1),
      departureDate: publicPricingDate(1),
      priceTotalMinor: "1",
      pricingCurrency: "USD",
      taxRateBps: "0",
      vesselBeamM: "3.8",
      vesselDraftM: "2.1",
      vesselLengthM: "12.5",
    });
    await page.goto(`${publicPricingPath}?${query}#booking-entry`);
    const quote = page.getByRole("region", { name: "Price breakdown", exact: true });
    await expect(quote).toHaveAttribute("data-price-total-minor", "9272");
    await expect(quote.getByText("€92.72", { exact: true })).toBeVisible();
    await quote.getByText("View rate and fee details", { exact: true }).click();
    const rates = quote.getByRole("term").filter({ hasText: /Baltic (high|autumn) season/ });
    await expect(rates).toHaveText([
      /Baltic high season\s*1 night · €3\.00 \/ m · 12\.50 m/,
      /Baltic autumn season\s*1 night · €2\.20 \/ m · 12\.50 m/,
    ]);
    await expect(page.locator("[data-booking-id], [data-hold-id]")).toHaveCount(0);
  });

  test("capacity lost before payment requires a new availability check without Checkout", async ({ page }, testInfo) => {
    const secretKey = process.env.SUPABASE_SECRET_KEY;
    test.skip(!secretKey, "Requires local server-only Supabase key.");
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
    if (!["localhost", "127.0.0.1"].includes(new URL(url).hostname)) throw new Error("Local database required.");
    const supabase = createClient(url, secretKey!, { auth: { autoRefreshToken: false, persistSession: false } });
    const stay = futureMarinaStay(12, 2);
    const query = new URLSearchParams({ ...stay, eta: "14:30", etd: "10:00", vesselBeamM: "5.8", vesselDraftM: "3.1", vesselLengthM: "19", vesselName: "Payment race test" });
    await page.goto(`/marina/marina-a?${query}#booking-entry`);
    const cta = page.getByRole("button", { name: "Continue to Payment", exact: true });
    await expect(cta).toBeVisible();
    const attempt = await page.locator('[name="holdIdempotencyKey"]').inputValue();
    const { data, error } = await supabase.rpc("create_booking_hold", {
      target_marina_id: "d1000000-0000-4000-8000-000000000001", request_idempotency_key: crypto.randomUUID(),
      requested_arrival: stay.arrivalDate, requested_departure: stay.departureDate, requested_eta: "14:30", requested_etd: "10:00",
      requested_length_m: 19, requested_beam_m: 5.8, requested_draft_m: 3.1, requested_vessel_name: "Competing guest",
      calculated_price_currency: "EUR", calculated_price_total_minor: 10000,
      calculated_price_snapshot: { version: 1, currency: "EUR", totalMinor: 10000, ...stay, vesselLengthM: 19 },
      request_session_hash: crypto.randomUUID().replaceAll("-", "").repeat(2), request_network_hash: crypto.randomUUID().replaceAll("-", "").repeat(2),
    });
    expect(error).toBeNull();
    expect(data?.[0].outcome).toBe("created");
    try {
      await cta.click();
      await expect(page.getByRole("alert").filter({ hasText: "Availability has changed" })).toBeVisible();
      await expect(cta).toBeDisabled();
      await expect(page.locator('[data-hold-token]')).toHaveCount(0);
      const attempted = await supabase.from("booking_holds").select("id").eq("idempotency_key", attempt);
      expect(attempted.error).toBeNull();
      expect(attempted.data).toEqual([]);
    } finally {
      const released = await supabase.rpc("release_booking_hold_after_checkout_failure", { target_hold_token: data![0].hold_token! });
      expect(released.error).toBeNull();
    }
    if (testInfo.project.name === "mobile") await page.getByRole("button", { name: "Back / Edit Search" }).click();
    await page.getByRole("button", { name: "Check Availability" }).click();
    await expect(cta).toBeEnabled();
    expect(await page.locator('[name="holdIdempotencyKey"]').inputValue()).not.toBe(attempt);
  });

  test("Stripe return stays pending until the signed webhook result is recorded", async ({ page }, testInfo) => {
    const secretKey = process.env.SUPABASE_SECRET_KEY;
    test.skip(!secretKey, "Requires the local server-only Supabase secret key.");
    const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321", secretKey!, { auth: { autoRefreshToken: false, persistSession: false } });
    const holdKey = crypto.randomUUID();
    const dateOffset = Number.parseInt(holdKey.replaceAll("-", "").slice(0, 8), 16) % 1_000;
    const arrival = new Date(Date.UTC(2035, 0, 1 + dateOffset));
    const departure = new Date(arrival);
    departure.setUTCDate(arrival.getUTCDate() + 2);
    const arrivalDate = arrival.toISOString().slice(0, 10);
    const departureDate = departure.toISOString().slice(0, 10);
    const sessionId = `cs_test_${crypto.randomUUID().replaceAll("-", "")}`;
    const { data: holdRows, error: holdError } = await supabase.rpc("create_booking_hold", {
      target_marina_id: "d1000000-0000-4000-8000-000000000001", request_idempotency_key: holdKey,
      requested_arrival: arrivalDate, requested_departure: departureDate, requested_eta: "14:00", requested_etd: "10:00",
      requested_vessel_name: "Webhook Return", requested_length_m: 19, requested_beam_m: 5.8, requested_draft_m: 3.1,
      calculated_price_currency: "EUR", calculated_price_total_minor: 10000,
      calculated_price_snapshot: { version: 1, currency: "EUR", totalMinor: 10000, arrivalDate, departureDate, vesselLengthM: 19 },
      request_session_hash: "3".repeat(64), request_network_hash: "4".repeat(64),
    });
    expect(holdError).toBeNull();
    expect(holdRows?.[0].outcome).toBe("created");
    const holdToken = holdRows![0].hold_token!;
    const { data: prepared, error: prepareError } = await supabase.rpc("prepare_booking_checkout", { target_hold_token: holdToken });
    expect(prepareError).toBeNull();
    expect(prepared?.[0].outcome).toBe("ready");
    const { data: attached, error: attachError } = await supabase.rpc("attach_booking_checkout_session", { target_payment_id: prepared![0].payment_id!, target_session_id: sessionId });
    expect(attachError).toBeNull();
    expect(attached).toBe(true);

    await page.goto(`/marina/marina-a/checkout/return?session_id=${sessionId}`);
    await expect(page.getByRole("heading", { name: "Confirming your booking...", exact: true })).toBeVisible();
    await expect(page.getByText(/waiting for payment confirmation/i)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Booking confirmed", exact: true })).toHaveCount(0);
    await expect(page.getByText("Amount paid", { exact: true })).toHaveCount(0);
    const payment = () => supabase.from("booking_payments").select("status, paid_at").eq("id", prepared![0].payment_id!).single();
    const before = await payment();
    expect(before.error).toBeNull();
    expect(before.data).toEqual({ status: "pending", paid_at: null });

    // Simulate the persisted result of a verified webhook. Signature verification
    // at the HTTP boundary is exercised in stripe-webhook-route.test.ts.
    const { error: eventError } = await supabase.rpc("process_stripe_checkout_event", {
      target_event_id: `evt_${crypto.randomUUID().replaceAll("-", "")}`, target_event_type: "checkout.session.completed",
      target_stripe_account_id: "acct_testmarinaa", target_session_id: sessionId, target_payment_intent_id: `pi_${testInfo.project.name}`,
      target_payment_status: "paid", target_amount_total_minor: 10000, target_currency: "eur", target_hold_token: holdToken,
      target_customer_name: "Webhook Return Guest", target_customer_email: "webhook-return@example.test",
      target_customer_phone: "+37120000000",
    });
    expect(eventError).toBeNull();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Booking confirmed", exact: true })).toBeVisible();
    const after = await payment();
    expect(after.error).toBeNull();
    expect(after.data).toEqual({ status: "paid", paid_at: expect.any(String) });
  });

  test("public availability distinguishes suitable capacity that is full", async ({ page }) => {
    const secretKey = process.env.SUPABASE_SECRET_KEY;
    test.skip(!secretKey, "Requires the local server-only Supabase secret key.");
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321",
      secretKey!,
      { auth: { autoRefreshToken: false, persistSession: false } },
    );
    const today = new Date();
    const arrival = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 40));
    const departure = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 43));
    const isoDate = (value: Date) => value.toISOString().slice(0, 10);
    const { data: booking, error } = await supabase
      .from("bookings")
      .insert({
        arrival_date: isoDate(arrival),
        customer_email: "capacity-fixture@example.test",
        customer_name: "Capacity fixture",
        customer_phone: "+371 20000999",
        departure_date: isoDate(departure),
        eta: "14:00",
        etd: "10:00",
        marina_id: "d1000000-0000-4000-8000-000000000001",
        vessel_beam_m: 5.8,
        vessel_draft_m: 3.1,
        vessel_length_m: 19,
        vessel_name: "Capacity Fixture",
      })
      .select("id")
      .single();
    expect(error).toBeNull();
    expect(booking).toBeTruthy();

    try {
      const query = new URLSearchParams({
        arrivalDate: isoDate(arrival),
        departureDate: isoDate(departure),
        eta: "15:00",
        etd: "09:00",
        vesselBeamM: "5.8",
        vesselDraftM: "3.1",
        vesselLengthM: "19",
      });
      await page.goto(`/marina/marina-a?${query.toString()}#booking-entry`);

      const result = page.locator("[data-availability='capacity_full']");
      await expect(result).toContainText("Unavailable — suitable capacity is full");
      await expect(result).not.toContainText(/d5000000|BK-|C-03|berth id|booking id|price/i);
    } finally {
      if (booking) await supabase.from("bookings").delete().eq("id", booking.id);
    }
  });

  test("booking search reports invalid stay and dimensions without losing input", async ({ page }) => {
    const today = new Date();
    const arrival = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 20));
    const isoDate = arrival.toISOString().slice(0, 10);

    await page.goto(
      `/marina/marina-a?arrivalDate=${isoDate}&departureDate=${isoDate}&etaWindow=invalid&vesselName=Kept+Name&vesselLengthM=0&vesselBeamM=3.8&vesselDraftM=2.1&searchAttempt=invalid-search#booking-entry`,
    );

    await expect(page.getByText("Departure must be after arrival.")).toBeVisible();
    await expect(page.getByText("Choose an arrival window or select Not sure yet.")).toBeVisible();
    await expect(page.getByText("Use 0.01–9999.99 m.")).toBeVisible();
    await expect(page.getByLabel("Vessel name")).toHaveValue("Kept Name");
    await expect(page.getByLabel("Length")).toHaveValue("0");
    await expect(page.locator("[data-search-ready='true']")).toHaveCount(0);
  });
});

test("protected dashboard routes preserve a safe return destination", async ({ page }) => {
  await page.goto("/dashboard/arrivals");
  await expect(page).toHaveURL(/\/login\?next=%2Fdashboard%2Farrivals$/);
});

test("public signup is disabled for invitation-only accounts", async ({ page }) => {
  await page.goto("/signup");
  await expect(page).toHaveURL(/\/login$/);
});

test("callback failures stay on the Berthio origin", async ({ page }) => {
  await page.goto("/auth/callback?next=https://attacker.example");
  await expect(page).toHaveURL(/\/login\?error=invalid-callback$/);
});

test.describe("local Supabase marina auth", () => {
  test.skip(
    !process.env.E2E_SUPABASE_READY,
    "Requires a running local Supabase stack and an invited marina user.",
  );

  test("failed login shows a sanitized error", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill("not-a-user@example.com");
    await page.getByLabel("Password", { exact: true }).fill("incorrect-password");
    await page.getByRole("button", { name: "Sign In" }).click();
    await expect(page.getByText("Email or password is incorrect.", { exact: true })).toBeVisible();
  });

  test("invited marina user can access the dashboard and log out", async ({ page }, testInfo) => {
    const email = process.env.E2E_MARINA_EMAIL;
    const password = process.env.E2E_MARINA_PASSWORD;
    test.skip(!email || !password, "Requires invited marina credentials.");
    await page.goto("/login");
    await page.getByLabel("Email").fill(email!);
    await page.getByLabel("Password", { exact: true }).fill(password!);
    await page.getByRole("button", { name: "Sign In" }).click();
    await completeAdminMfa(page);
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { name: "Overview", exact: true })).toBeVisible();
    await expect(page.locator(".overview-insight-card")).toHaveCount(4);
    await expect(page.locator("[data-berth-id]")).toHaveCount(12);
    await expect(page.getByRole("navigation", { name: "Quick actions" }).getByRole("link")).toHaveCount(4);
    await expect(page.getByRole("complementary", { name: "Select a berth" })).toContainText(
      "Select a berth on the map to view its details.",
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("overview.png"), fullPage: true });
    await page.locator("[data-berth-id]").first().click();
    const panel = page.getByRole("complementary", { name: "Berth A-01" });
    await expect(panel).toBeVisible();
    const update = panel.getByRole("button", { name: "Update status" });
    const status = panel.getByLabel("Operational status");
    await expect(update).toBeDisabled();
    await status.selectOption("blocked");
    await expect(update).toBeEnabled();
    await status.selectOption("available");
    await expect(update).toBeDisabled();
    await page.screenshot({ path: testInfo.outputPath("overview-selected-berth.png"), fullPage: true });
    await expectBerthPanelToFit(page, panel, testInfo.project.name === "mobile" ? [390, 320] : [1440, 768]);
    await page.getByRole("navigation", { name: "Quick actions" }).getByRole("link", { name: "Berth inventory" }).click();
    await expect(page).toHaveURL(/\/dashboard\/berths$/);
    // Tenant identity belongs to the persistent DashboardShell on every route.
    await expect(page.locator(".overview-tenant")).toHaveCount(1);
    await expect(page.locator(".overview-tenant")).toContainText("Marina A");
    await expect(page.locator(".overview-tenant")).not.toContainText("Marina B");

    await page.getByRole("button", { name: "Log out" }).click();
    await expect(page).toHaveURL(/\/login$/);
  });

  test("bookings list keeps six columns, real records and working filters", async ({ page }, testInfo) => {
    const runtimeErrors: string[] = [];
    page.on("pageerror", (error) => { runtimeErrors.push(error.message); console.error(error.message); });
    const email = process.env.E2E_MARINA_EMAIL;
    const password = process.env.E2E_MARINA_PASSWORD;
    test.skip(!email || !password, "Requires invited marina credentials.");
    await page.goto("/login");
    await page.getByLabel("Email").fill(email!);
    await page.getByLabel("Password", { exact: true }).fill(password!);
    await page.getByRole("button", { name: "Sign In" }).click();
    await completeAdminMfa(page);
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto("/dashboard/bookings");
    await expect(page.getByRole("columnheader")).toHaveText(["Booking", "Stay", "Berth", "Status", "Payment", "Actions"]);
    await expect(page.getByRole("region", { name: "Booking status summary" }).locator("article")).toHaveCount(3);
    await expect(page.locator(".overview-activity-panel")).toHaveCount(0);
    const first = page.locator("tbody tr").first();
    await expect(first).toBeVisible();
    const reference = await first.locator("td").first().getByRole("link").getAttribute("title");
    const detailHref = await first.getByRole("link", { name: /^View booking/ }).getAttribute("href");
    const count = await page.locator("tbody tr").count();
    await expect(first.locator(".booking-status")).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("bookings-list.png"), fullPage: true });
    await page.getByLabel("Search bookings").fill(reference!);
    await expect(page.locator("tbody tr")).toHaveCount(1);
    await page.getByLabel("Search bookings").fill("no-such-booking-e2e");
    await expect(page.getByRole("heading", { name: "No matching bookings" })).toBeVisible();
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(page.locator("tbody tr")).toHaveCount(count);
    await page.getByLabel("Booking status filter").selectOption("confirmed");
    for (const status of await page.locator("tbody .booking-status").allTextContents()) expect(status).toBe("Confirmed");
    await page.getByRole("button", { name: "Clear filters" }).click();
    await page.locator("summary").filter({ hasText: "Date range" }).click();
    await page.getByLabel("Stay through", { exact: true }).fill("1900-01-01");
    await expect(page.locator("tbody tr")).toHaveCount(0);
    await page.getByRole("button", { name: "Clear filters" }).click();
    await page.locator("summary").filter({ hasText: "Date range" }).click();
    await page.locator("summary").filter({ hasText: "More filters" }).click();
    await page.getByLabel("Payment filter").selectOption("paid");
    for (const value of await page.locator("tbody tr td:nth-child(5)").allTextContents()) expect(value).toBe("Paid");
    await page.getByRole("button", { name: "Clear filters" }).click();
    await page.locator("summary").filter({ hasText: "More filters" }).click();
    await first.getByRole("link", { name: /^View booking/ }).click();
    await expect(page).toHaveURL(new RegExp(`${detailHref}$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(reference!);
    await page.goto("/dashboard/bookings");
    await page.getByLabel("Search bookings").fill(reference!);
    await expect(page.locator("tbody tr")).toHaveCount(1);
    await page.getByRole("link", { name: "Create booking" }).click();
    await expect(page).toHaveURL(/\/dashboard\/bookings\/new$/, { timeout: 15000 });
    expect(runtimeErrors).toEqual([]);
  });

  test("marina admin can update profile contacts and IANA timezone", async ({ page }, testInfo) => {
    test.slow();
    const email = process.env.E2E_MARINA_EMAIL;
    const password = process.env.E2E_MARINA_PASSWORD;
    test.skip(!email || !password, "Requires admin credentials.");

    const suffix = `${testInfo.project.name}-${Date.now()}`;
    const contactEmail = `harbour-${suffix}@example.test`;
    let original: { contactEmail: string; contactPhone: string; timezone: string; websiteUrl: string } | null = null;

    async function submitProfile(target: Page) {
      const [response] = await Promise.all([
        target.waitForResponse((result) => result.request().method() === "POST"
          && new URL(result.url()).pathname === "/dashboard/settings/general"),
        target.getByRole("button", { name: "Save marina profile", exact: true }).click(),
      ]);
      expect(response.ok()).toBe(true);
    }

    try {
      await page.goto("/login");
      await page.getByLabel("Email").fill(email!);
      await page.getByLabel("Password", { exact: true }).fill(password!);
      await page.getByRole("button", { name: "Sign In" }).click();
      await completeAdminMfa(page);
      await expect(page).toHaveURL(/\/dashboard$/);
      await page.getByRole("link", { name: "Settings" }).click();
      await page.getByRole("link", { name: "General", exact: true }).click();
      await expect(page.getByRole("heading", { name: "General Settings" })).toBeVisible();

      original = {
        contactEmail: await page.getByLabel("Contact email").inputValue(),
        contactPhone: await page.getByLabel("Contact phone").inputValue(),
        timezone: await page.getByLabel("IANA timezone").inputValue(),
        websiteUrl: await page.getByLabel("Website").inputValue(),
      };
      const stalePage = await page.context().newPage();
      await stalePage.goto("/dashboard/settings/general");
      await expect(stalePage.getByRole("heading", { name: "General Settings" })).toBeVisible();

      await page.getByLabel("Contact email").fill(contactEmail);
      await page.getByLabel("Contact phone").fill("+371 20 123 456");
      await page.getByLabel("Website").fill("https://marina.example/visitor");
      await page.getByLabel("IANA timezone").fill("Europe/London");
      await submitProfile(page);

      await expect(page.getByRole("status")).toHaveText("Marina profile updated.");
      await page.reload();
      await expect(page.getByLabel("IANA timezone")).toHaveValue("Europe/London");

      await page.goto("/marina/marina-a");
      await expect(page.getByRole("link", { name: "Contact", exact: true })).toHaveAttribute("href", `mailto:${contactEmail}`);
      await expect(page.getByText("Arrival times in Europe/London", { exact: true })).toBeVisible();
      await expect(page.getByRole("link", { name: "+371 20 123 456" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Marina website" })).toHaveAttribute(
        "href",
        "https://marina.example/visitor",
      );

      await stalePage.getByLabel("Contact phone").fill("+371 20 999 999");
      await submitProfile(stalePage);
      await expect(stalePage.locator(".form-message[role='alert']")).toContainText(
        "This profile changed after the page was opened",
      );
      await stalePage.close();
    } finally {
      if (original) {
        await page.goto("/dashboard/settings/general");
        await page.getByLabel("Contact email").fill(original.contactEmail);
        await page.getByLabel("Contact phone").fill(original.contactPhone);
        await page.getByLabel("Website").fill(original.websiteUrl);
        await page.getByLabel("IANA timezone").fill(original.timezone);
        await submitProfile(page);
        await expect(page.getByRole("status")).toHaveText("Marina profile updated.");
      }
    }
  });

  test("marina admin can unpublish the public page without changing its slug flow", async ({ page }) => {
    const email = process.env.E2E_MARINA_EMAIL;
    const password = process.env.E2E_MARINA_PASSWORD;
    const secretKey = process.env.SUPABASE_SECRET_KEY;
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    test.skip(!email || !password || !secretKey || !supabaseUrl, "Requires admin credentials and the local server key.");
    const service = createClient(supabaseUrl!, secretKey!, { auth: { persistSession: false } });
    const users = await service.auth.admin.listUsers();
    const actor = users.data.users.find((user) => user.email === email);
    expect(users.error).toBeNull();
    expect(actor).toBeTruthy();

    try {
      await page.goto("/login");
      await page.getByLabel("Email").fill(email!);
      await page.getByLabel("Password", { exact: true }).fill(password!);
      await page.getByRole("button", { name: "Sign In" }).click();
      await completeAdminMfa(page);
      await expect(page).toHaveURL(/\/dashboard$/);
      await page.goto("/dashboard/settings/publishing");
      await expect(page.getByRole("heading", { name: "Publishing", exact: true })).toBeVisible();
      await expect(page.getByText("Published", { exact: true })).toBeVisible();
      await expect(page.getByText("/marina/marina-a", { exact: false })).toBeVisible();

      await page.getByRole("button", { name: "Unpublish Booking Page" }).click();
      await expect(page.locator(".form-message[role='status']")).toContainText("Public booking page unpublished");
      await page.goto("/marina/marina-a");
      await expect(page.locator("body")).toContainText("404");
    } finally {
      const marina = await service.from("marinas").select("updated_at").eq("id", "d1000000-0000-4000-8000-000000000001").single();
      expect(marina.error).toBeNull();
      const restored = await service.rpc("set_marina_publication_state", {
        target_marina_id: "d1000000-0000-4000-8000-000000000001",
        target_actor_id: actor!.id,
        expected_updated_at: marina.data!.updated_at,
        requested_public: true,
        integrations_ready: true,
      });
      expect(restored.error).toBeNull();
      expect(["updated", "unchanged"]).toContain(restored.data?.[0].outcome);
    }
  });

  test("marina staff can log in and open tenant-scoped operations", async ({ page }) => {
    const email = process.env.E2E_MARINA_STAFF_EMAIL;
    const password = process.env.E2E_MARINA_PASSWORD;
    test.skip(!email || !password, "Requires invited marina staff credentials.");

    await page.goto("/login");
    await page.getByLabel("Email").fill(email!);
    await page.getByLabel("Password", { exact: true }).fill(password!);
    await page.getByRole("button", { name: "Sign In" }).click();

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.locator(".app-user").getByText(email!, { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Settings" })).toHaveCount(0);
    await page.goto("/dashboard/settings");
    await expect(page.locator("body")).toContainText("404");
    await page.goto("/dashboard/settings/publishing");
    await expect(page.locator("body")).toContainText("404");
    await page.goto("/dashboard/bookings/new");
    await expect(page.getByRole("heading", { name: "Create manual booking" })).toBeVisible();
  });

  test("audit history gives admins a marina log and staff entity-level access", async ({ page }, testInfo) => {
    const adminEmail = process.env.E2E_MARINA_EMAIL;
    const staffEmail = process.env.E2E_MARINA_STAFF_EMAIL;
    const password = process.env.E2E_MARINA_PASSWORD;
    test.skip(!adminEmail || !staffEmail || !password, "Requires invited admin and staff credentials.");

    await page.goto("/login");
    await page.getByLabel("Email").fill(adminEmail!);
    await page.getByLabel("Password", { exact: true }).fill(password!);
    await page.getByRole("button", { name: "Sign In" }).click();
    await completeAdminMfa(page);
    await page.getByRole("link", { name: "Settings", exact: true }).click();
    await expect(page.getByRole("link", { name: /Audit Log/i })).toBeVisible();
    await page.getByRole("link", { name: /Audit Log/i }).click();
    await expect(page.getByRole("heading", { name: "Audit Log" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Marina audit history", exact: true }).getByRole("table")).toBeVisible();
    await expect(page.locator("tbody tr").first()).toBeVisible();
    await page.getByRole("button", { name: "Log out" }).click();

    await page.getByLabel("Email").fill(staffEmail!);
    await page.getByLabel("Password", { exact: true }).fill(password!);
    await page.getByRole("button", { name: "Sign In" }).click();
    await completeAdminMfa(page);
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("link", { name: /Audit Log/i })).toHaveCount(0);
    await page.goto("/dashboard/audit");
    await expect(page.getByRole("heading", { name: "This page could not be found." })).toBeVisible();

    const today = new Date();
    const offset = (testInfo.project.name === "mobile" ? 21_000 : 20_000) + (Date.now() % 500);
    const arrival = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + offset));
    const departure = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + offset + 2));
    const isoDate = (value: Date) => value.toISOString().slice(0, 10);
    await page.goto("/dashboard/bookings/new");
    await page.getByLabel("Arrival date", { exact: true }).fill(isoDate(arrival));
    await page.getByLabel("Departure date", { exact: true }).fill(isoDate(departure));
    await page.getByLabel("ETA").fill("14:00");
    await page.getByLabel("ETD").fill("10:00");
    await page.getByLabel("Customer name").fill(`Audit E2E ${Date.now()}`);
    await page.getByLabel("Email").fill(`audit-${Date.now()}@example.test`);
    await page.getByLabel("Phone").fill("+371 20000808");
    await page.locator("summary").filter({ hasText: "Optional vessel details" }).click();
    await page.getByLabel("Vessel name").fill("Audit Logbook");
    await page.getByLabel("Length (m)").fill("8");
    await page.getByLabel("Beam (m)").fill("2.8");
    await page.getByLabel("Draft (m)").fill("1.4");
    await page.getByLabel("Booking total (€)").fill("60.00");
    await page.getByRole("button", { name: "Create booking" }).click();
    await expect(page).toHaveURL(/\/dashboard\/bookings\/[0-9a-f-]+$/, { timeout: 30_000 });
    await expect(page.getByRole("heading", { name: "History / Activity", exact: true })).toBeVisible();
    const history = page.getByRole("region", { name: "History / Activity", exact: true });
    for (const event of ["booking / created", "payment / balance_changed"]) {
      const entry = history.getByRole("listitem").filter({ has: page.getByText(event, { exact: true }) });
      await expect(entry.getByText(staffEmail!, { exact: true })).toBeVisible();
    }
  });

  test("Marina A cannot open a Marina B berth by manipulated id", async ({ page }) => {
    const email = process.env.E2E_MARINA_EMAIL;
    const password = process.env.E2E_MARINA_PASSWORD;
    test.skip(!email || !password, "Requires invited marina credentials.");

    await page.goto("/login");
    await page.getByLabel("Email").fill(email!);
    await page.getByLabel("Password", { exact: true }).fill(password!);
    await page.getByRole("button", { name: "Sign In" }).click();
    await completeAdminMfa(page);
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.goto(
      "/dashboard/berths/e5000000-0000-4000-8000-000000000001",
    );
    await expect(page.getByRole("heading", { name: "This page could not be found." })).toBeVisible();
    await expect(page.getByText("E-01", { exact: true })).toHaveCount(0);
  });

  test("password recovery reaches local Mailpit and opens the reset page", async ({
    page,
    request,
  }, testInfo) => {
    const email = process.env.E2E_RECOVERY_EMAIL;
    const passwordBase = process.env.E2E_RECOVERY_PASSWORD;
    test.skip(!email || !passwordBase, "Requires recovery-test marina credentials.");
    const password = `${passwordBase}-${testInfo.project.name}`;

    type MailpitSummary = {
      ID: string;
      To?: Array<{ Address?: string }>;
    };
    type MailpitList = { messages?: MailpitSummary[] };

    const initialResponse = await request.get(
      `${process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324"}/api/v1/messages`,
    );
    expect(initialResponse.ok()).toBe(true);
    const initialMailbox = (await initialResponse.json()) as MailpitList;
    const existingMessageIds = new Set(
      initialMailbox.messages?.map((message) => message.ID) ?? [],
    );

    await page.goto("http://localhost:3000/forgot-password");
    await page.getByLabel("Email").fill(email!);
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(page.getByRole("status")).toContainText("a reset link is on its way");

    let message: MailpitSummary | undefined;
    await expect
      .poll(async () => {
        const response = await request.get(`${process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324"}/api/v1/messages`);
        expect(response.ok()).toBe(true);
        const mailbox = (await response.json()) as MailpitList;
        message = mailbox.messages?.find((candidate) =>
          !existingMessageIds.has(candidate.ID) &&
          candidate.To?.some((recipient) => recipient.Address === email),
        );
        return Boolean(message);
      })
      .toBe(true);

    const response = await request.get(
      `${process.env.E2E_MAILPIT_URL ?? "http://127.0.0.1:54324"}/api/v1/message/${message!.ID}`,
    );
    expect(response.ok()).toBe(true);
    const detail = (await response.json()) as { HTML?: string };
    const href = detail.HTML?.match(/href="([^"]+)"/)?.[1]?.replaceAll("&amp;", "&");
    expect(href).toBeTruthy();

    await page.goto(href!);
    await expect(page).toHaveURL(/\/mfa\?next=%2Freset-password$/);
    await completeAdminMfa(page, /\/reset-password$/);
    await expect(page.getByRole("heading", { name: "Secure your account" })).toBeVisible();

    await page.getByLabel("New password", { exact: true }).fill(password!);
    await page.getByLabel("Confirm new password").fill(password!);
    await page.getByRole("button", { name: "Update password" }).click();
    await expect(page).toHaveURL(
      "http://localhost:3000/login?message=password-updated",
    );

    await page.getByLabel("Email").fill(email!);
    await page.getByLabel("Password", { exact: true }).fill(password!);
    await page.getByRole("button", { name: "Sign In" }).click();
    await completeAdminMfa(page);
    await expect(page).toHaveURL("http://localhost:3000/dashboard");
    await expect(page.locator(".overview-tenant")).toHaveCount(1);
    await expect(page.locator(".overview-tenant")).toContainText("Marina B");
    await expect(page.locator(".overview-tenant")).not.toContainText("Marina A");
  });

  test("recovery token confirmation reaches reset and restores the normal MFA gate", async ({ page }, testInfo) => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SECRET_KEY;
    test.skip(!url || !key || !process.env.E2E_RECOVERY_PASSWORD, "Requires isolated local recovery user.");
    const service = createClient(url!, key!, { auth: { persistSession: false } });
    const email = `recovery-confirm-${testInfo.project.name}@berthio.test`;
    const created = await service.auth.admin.createUser({
      email, password: process.env.E2E_RECOVERY_PASSWORD!, email_confirm: true,
    });
    expect(created.error).toBeNull();
    try {
      const membership = await service.from("organization_members").insert({
        organization_id: "e0000000-0000-4000-8000-000000000002",
        user_id: created.data.user!.id, role: "marina_admin", status: "active",
      });
      expect(membership.error).toBeNull();

      await page.goto("/login");
      await page.getByLabel("Work Email").fill(email);
      await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_RECOVERY_PASSWORD!);
      await page.getByRole("button", { name: "Sign In", exact: true }).click();
      const secret = await completeAdminMfa(page);
      expect(secret).toMatch(/^[A-Z2-7]+$/);
      await page.goto("/logout");
      await expect(page).toHaveURL(/\/login$/);

      const { data, error } = await service.auth.admin.generateLink({ type: "recovery", email });
      expect(error).toBeNull();
      if (!data.properties) throw new Error("Recovery link was not generated.");
      await page.goto(`http://localhost:3000/auth/confirm?type=recovery&token_hash=${encodeURIComponent(data.properties.hashed_token)}&next=/reset-password`);
      await expect(page).toHaveURL(/\/mfa\?next=%2Freset-password$/);
      await page.getByLabel("Authenticator code").fill(totp(secret!));
      await page.getByRole("button", { name: "Verify" }).click();
      await expect(page).toHaveURL(/\/reset-password$/);
      await expect(page.getByRole("heading", { name: "Secure your account" })).toBeVisible();

      const password = `Recovery-${testInfo.project.name}-${Date.now()}`;
      await page.getByLabel("New password", { exact: true }).fill(password);
      await page.getByLabel("Confirm new password").fill(password);
      await page.getByRole("button", { name: "Update password" }).click();
      await expect(page).toHaveURL(/\/login\?message=password-updated$/);
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Password", { exact: true }).fill(password);
      await page.getByRole("button", { name: "Sign In" }).click();
      await expect(page).toHaveURL(/\/mfa\?next=%2Fdashboard$/);
      await page.getByLabel("Authenticator code").fill(totp(secret!));
      await page.getByRole("button", { name: "Verify" }).click();
      await expect(page).toHaveURL(/\/dashboard$/);
    } finally {
      expect((await service.auth.admin.deleteUser(created.data.user!.id)).error).toBeNull();
    }
  });

  test("marina admin can create and operate a berth", async ({ page }) => {
    const email = process.env.E2E_MARINA_EMAIL;
    const password = process.env.E2E_MARINA_PASSWORD;
    test.skip(!email || !password, "Requires invited marina credentials.");
    const code = `E2E-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const db = localMarinaDatabase();

    await page.goto("/login");
    await page.getByLabel("Email").fill(email!);
    await page.getByLabel("Password", { exact: true }).fill(password!);
    await page.getByRole("button", { name: "Sign In" }).click();
    await completeAdminMfa(page);
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto("/dashboard/berths");
    await expect(page.getByRole("heading", { name: "Berths", exact: true })).toBeVisible();
    await expect(page.getByText("A-01", { exact: true })).toBeVisible();

    await page.getByRole("link", { name: "Add berth" }).click();
    await page.getByLabel("Berth Code / Name").fill(code);
    await page.getByLabel("Zone").fill("E2E Pier");
    await page.getByLabel("Maximum Length").fill("17.5");
    await page.getByLabel("Maximum Beam").fill("5.2");
    await page.getByLabel("Maximum Draft").fill("2.9");
    await page.getByLabel("Priority").fill("7");
    await page.getByRole("combobox", { name: "Initial Status" }).selectOption("available");
    await page.getByLabel("Allow smaller vessels").uncheck();
    let berthId: string | undefined;
    try {
      await page.getByRole("button", { name: "Add Berth", exact: true }).click();

      await expect(page).toHaveURL(/\/dashboard\/berths\/[0-9a-f-]+$/);
      berthId = new URL(page.url()).pathname.split("/").at(-1);
      await expect(page.getByRole("heading", { name: `Berth ${code}` })).toBeVisible();
      const specifications = page.getByRole("region", { name: "Physical Limits & Specifications" });
      const summary = page.getByRole("complementary", { name: "Berth summary" });
      await expect(specifications.locator("div").filter({ has: page.getByText("Allow Smaller Vessels", { exact: true }) }).getByRole("definition")).toHaveText("No");

      await page.getByRole("link", { name: "Edit berth" }).click();
      await page.getByLabel("Zone").fill("E2E North Pier");
      await page.getByLabel("Status").selectOption("blocked");
      await page.getByRole("button", { name: "Save berth" }).click();
      await expect(summary.getByText("Blocked", { exact: true })).toBeVisible();
      await expect(specifications.getByText("E2E North Pier", { exact: true })).toBeVisible();
      await expect(summary.getByText("17.50 m", { exact: true })).toBeVisible();

      await page.getByRole("link", { name: "Edit berth" }).click();
      await page.getByLabel("Status").selectOption("out_of_service");
      await page.getByRole("button", { name: "Save berth" }).click();
      await expect(summary.getByText("Out of service", { exact: true })).toBeVisible();
    } finally {
      const cleanup = await db.from("berths").delete().eq("marina_id", PILOT_MARINA_ID).eq("code", code).select("id");
      expect(cleanup.error).toBeNull();
      if (berthId) expect(cleanup.data).toEqual([{ id: berthId }]);
    }
  });

  test("marina admin previews row errors and atomically imports berth CSV", async ({ page }, testInfo) => {
    const email = process.env.E2E_MARINA_EMAIL;
    const password = process.env.E2E_MARINA_PASSWORD;
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const secretKey = process.env.SUPABASE_SECRET_KEY;
    test.skip(!email || !password || !supabaseUrl || !secretKey, "Requires admin credentials and the local server key.");
    const service = createClient(supabaseUrl!, secretKey!, { auth: { persistSession: false } });
    const suffix = `${testInfo.project.name.slice(0, 3).toUpperCase()}-${Date.now().toString().slice(-7)}`;
    const codes = [`IMP-${suffix}-A`, `IMP-${suffix}-B`];
    const header = "berth_code,zone,max_length_m,max_beam_m,max_draft_m,status,priority,allow_smaller_vessels";

    try {
      await page.goto("/login");
      await page.getByLabel("Email").fill(email!);
      await page.getByLabel("Password", { exact: true }).fill(password!);
      await page.getByRole("button", { name: "Sign In" }).click();
      await completeAdminMfa(page);
      await expect(page).toHaveURL(/\/dashboard$/);
      await page.goto("/dashboard/berths");
      await page.getByRole("link", { name: "Import CSV" }).click();
      await expect(page.getByRole("heading", { name: "Import berths" })).toBeVisible();

      await page.getByLabel("Berth inventory CSV").setInputFiles({
        name: "invalid-berths.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(`${header}\n${codes[0]},Test Pier,-1,4,2,reserved,10,true\n${codes[0]},Test Pier,12,4,2,available,11,true`),
      });
      const previewButton = page.getByRole("button", { name: "Preview import" });
      if (testInfo.project.name === "mobile") {
        await previewButton.evaluate((button) => {
          if (!(button instanceof HTMLButtonElement) || !(button.form instanceof HTMLFormElement)) {
            throw new Error("Preview submit button is not associated with a form.");
          }
          button.form.requestSubmit(button);
        });
      } else {
        await previewButton.click();
      }
      await expect(page.getByText("2 rows have errors. Nothing can be imported until every row is valid.")).toBeVisible();
      await expect(page.getByText(/duplicated in CSV rows 2, 3/).first()).toBeVisible();
      await expect(page.getByText(/Maximum length must be/)).toBeVisible();
      await expect(page.getByText(/Choose a valid operational status/)).toBeVisible();
      await expect(page.getByRole("button", { name: /Import \d+ Berths/ })).toBeDisabled();

      await page.getByLabel("Berth inventory CSV").setInputFiles([]);
      await page.getByLabel("Berth inventory CSV").setInputFiles({
        name: "valid-berths.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(`${header}\n${codes[0]},Test Pier,12.5,4.2,2.1,available,310,true\n${codes[1]},Test Pier,14,4.8,2.4,out_of_service,311,false`),
      });
      if (testInfo.project.name === "mobile") {
        await previewButton.evaluate((button) => {
          if (!(button instanceof HTMLButtonElement) || !(button.form instanceof HTMLFormElement)) {
            throw new Error("Preview submit button is not associated with a form.");
          }
          button.form.requestSubmit(button);
        });
      } else {
        await previewButton.click();
      }
      await expect(page.getByText("2 berths are ready for atomic import.")).toBeVisible();
      await expect(page.getByText(codes[0], { exact: true })).toBeVisible();
      await expect(page.getByText(codes[1], { exact: true })).toBeVisible();
      const importButton = page.getByRole("button", { name: "Import 2 berths" });
      if (testInfo.project.name === "mobile") {
        await importButton.evaluate((button) => {
          if (!(button instanceof HTMLButtonElement) || !(button.form instanceof HTMLFormElement)) {
            throw new Error("Import submit button is not associated with a form.");
          }
          button.form.requestSubmit(button);
        });
      } else {
        await importButton.click();
      }
      await expect(page.getByRole("heading", { name: "Import complete" })).toBeVisible();
      await expect(page.getByText("2 berths were imported atomically. Existing berths were unchanged.")).toBeVisible();

      const imported = await service.from("berths").select("id,marina_id,code").in("code", codes).order("code");
      expect(imported.error).toBeNull();
      expect(imported.data).toHaveLength(2);
      expect(imported.data?.every((berth) => berth.marina_id === "d1000000-0000-4000-8000-000000000001")).toBe(true);
      const audit = await service.from("audit_events").select("actor_id,after_data").eq("event_type", "berth.created").in("berth_id", imported.data!.map((berth) => berth.id));
      expect(audit.error).toBeNull();
      expect(audit.data).toHaveLength(2);
      expect(audit.data?.every((event) => event.actor_id !== null)).toBe(true);
    } finally {
      const cleanup = await service.from("berths").delete().in("code", codes);
      expect(cleanup.error).toBeNull();
    }
  });

  test("marina admin can inspect and persist pilot map status", async ({ page }, testInfo) => {
    const email = process.env.E2E_MARINA_EMAIL;
    const password = process.env.E2E_MARINA_PASSWORD;
    test.skip(!email || !password, "Requires invited marina credentials.");

    await page.goto("/login");
    await page.getByLabel("Email").fill(email!);
    await page.getByLabel("Password", { exact: true }).fill(password!);
    await page.getByRole("button", { name: "Sign In" }).click();
    await completeAdminMfa(page);
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto("/dashboard/marina-map");

    await expect(page.getByRole("heading", { name: "Marina map" })).toBeVisible();
    await expect(page.locator("[data-berth-id]")).toHaveCount(12);
    const emptyPanel = page.getByRole("complementary", { name: "Select a berth" });
    const panel = page.getByRole("complementary", { name: "Berth A-01" });
    await expect(emptyPanel).toContainText("Select a berth on the map to view its details.");
    await expect(page.getByRole("region", { name: "Berth status summary" }).locator("article")).toHaveCount(5);
    await expect(page.getByRole("navigation", { name: "Marina administration" }).getByRole("link", { name: "Berth Map" })).toHaveAttribute("aria-current", "page");
    await page.getByRole("button", { name: "Zoom in", exact: true }).click();
    await expect(page.getByLabel("Map zoom", { exact: true })).toHaveText("125%");
    await page.getByRole("button", { name: "Reset map view" }).click();
    await expect(page.getByLabel("Map zoom", { exact: true })).toHaveText("100%");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("berth-map.png"), fullPage: true });
    await page.getByRole("button", { name: /Berth A-01/ }).focus();
    await expect(page.getByRole("status", { name: "Berth preview" })).toContainText("Max 8 m length");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Berth A-01" })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("berth-map-selected.png"), fullPage: true });
    await page.getByRole("button", { name: "Close berth details" }).click();
    await expect(emptyPanel).toBeVisible();
    await expect(page.getByRole("button", { name: /Berth A-01/ })).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    await expect(emptyPanel).toBeVisible();
    await page.getByRole("button", { name: /Berth A-01/ }).click();
    await expect(page.getByRole("heading", { name: "Berth A-01" })).toBeVisible();
    await expect(page.getByText("8.00 m", { exact: true })).toBeVisible();
    await expect(panel.locator("header").getByText("Available", { exact: true })).toBeVisible();
    await expect(panel.getByText("No bookings assigned.")).toBeVisible();
    const berthId = await page.getByRole("button", { name: "Berth A-01, Available" }).getAttribute("data-berth-id");
    expect(berthId).toBeTruthy();
    expect(await panel.textContent()).not.toContain(berthId);

    const status = panel.getByLabel("Operational status");
    const update = panel.getByRole("button", { name: "Update status" });
    const record = panel.getByRole("link", { name: "Open full berth record" });
    await expectBerthPanelToFit(page, panel, testInfo.project.name === "mobile" ? [390, 320] : [1440, 768]);
    await expect(update).toBeDisabled();

    await panel.getByRole("button", { name: "Close berth details" }).focus();
    await page.keyboard.press("Tab");
    await expect(status).toBeFocused();
    await expect(status).toHaveCSS("outline-style", "solid");
    await status.selectOption("blocked");
    await expect(update).toBeEnabled();
    await page.keyboard.press("Tab");
    await expect(update).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByText("Operational status updated.", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Berth A-01, Blocked" })).toBeVisible();
    await expect(panel.getByText("Unavailable", { exact: true })).toBeVisible();
    await expect(status).toHaveValue("blocked");
    await expect(update).toBeDisabled();

    await page.reload();
    await expect(page.getByRole("button", { name: "Berth A-01, Blocked" })).toBeVisible();
    await page.getByRole("button", { name: "Berth A-01, Blocked" }).click();
    await page.getByLabel("Operational status").selectOption("available");
    await page.getByRole("button", { name: "Update status" }).click();
    await expect(page.getByRole("button", { name: "Berth A-01, Available" })).toBeVisible();
    await record.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/dashboard/berths/${berthId}$`));
    await expect(page.getByRole("heading", { name: /Berth A-01/, level: 1 })).toBeVisible();

    await page.goto("/dashboard/marina-map");
    const reservedBerth = page.getByRole("button", { name: "Berth B-02, Reserved" });
    await reservedBerth.click();
    const reservedPanel = page.getByRole("complementary", { name: "Berth B-02" });
    const reservedStatus = reservedPanel.getByLabel("Operational status");
    const reservedUpdate = reservedPanel.getByRole("button", { name: "Update status" });
    const warning = reservedPanel.getByRole("alert").filter({ hasText: "Operational conflict" });
    const confirm = warning.getByRole("button", { name: "Confirm outage, leave bookings unresolved" });
    const booking = reservedPanel.getByRole("link", { name: /BK-PILOT00002/ });
    await expect(booking).toContainText("19 May 2028");

    await reservedStatus.selectOption("blocked");
    await reservedUpdate.click();
    await expect(warning).toBeVisible();
    await expect(reservedStatus).toHaveValue("blocked");
    await expect(reservedBerth).toBeVisible();
    await reservedStatus.selectOption("out_of_service");
    await expect(confirm).toHaveCount(0);
    await reservedUpdate.click();
    await expect(confirm).toBeVisible();
    await expect(reservedBerth).toBeVisible();
    await confirm.click();
    await expect(page.getByRole("button", { name: "Berth B-02, Out Of Service" })).toBeVisible();
    await expect(reservedUpdate).toBeDisabled();
    await expect(booking).toBeVisible();

    await reservedStatus.selectOption("available");
    await reservedUpdate.click();
    await expect(reservedBerth).toBeVisible();
    await expect(reservedUpdate).toBeDisabled();
  });

  for (const { days, policy, recommendation } of [
    { days: 5, policy: "Partial refund (2 to 6 days before arrival)", recommendation: "€43.79 (50%)" },
    { days: 1, policy: "No refund (under 2 days before arrival)", recommendation: "€0.00 (0%)" },
  ]) test(`marina staff sees the saved cancellation summary with ${recommendation} recommended`, async ({ page }) => {
    test.slow();
    const email = process.env.E2E_MARINA_STAFF_EMAIL;
    const password = process.env.E2E_MARINA_PASSWORD;
    test.skip(!process.env.BERTHIO_ISOLATED_TESTS || !email || !password, "Requires isolated local marina staff fixtures.");
    const arrival = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    const departure = new Date(Date.now() + (days + 3) * 24 * 60 * 60 * 1000);
    const isoDate = (value: Date) => value.toISOString().slice(0, 10);

    await page.goto("/login");
    await page.getByLabel("Email").fill(email!);
    await page.getByLabel("Password", { exact: true }).fill(password!);
    await page.getByRole("button", { name: "Sign In" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto("/dashboard/bookings/new");
    await page.getByLabel("Arrival date", { exact: true }).fill(isoDate(arrival));
    await page.getByLabel("Departure date", { exact: true }).fill(isoDate(departure));
    await page.getByLabel("ETA").fill("14:00");
    await page.getByLabel("ETD").fill("10:00");
    await page.getByLabel("Customer name").fill(`Cancellation E2E ${Date.now()}`);
    await page.getByLabel("Email").fill(`cancellation-${Date.now()}@example.test`);
    await page.getByLabel("Phone").fill("+371 20000999");
    await page.locator("summary").filter({ hasText: "Optional vessel details" }).click();
    await page.getByLabel("Vessel name").fill("Cancellation Test Vessel");
    await page.getByLabel("Length (m)").fill("8");
    await page.getByLabel("Beam (m)").fill("2.8");
    await page.getByLabel("Draft (m)").fill("1.4");
    await page.getByLabel("Booking total (€)").fill("100.00");
    await page.getByRole("button", { name: "Create booking" }).click();
    await expect(page).toHaveURL(/\/dashboard\/bookings\/[0-9a-f-]+$/, { timeout: 30_000 });

    const summary = page.getByRole("region", { name: "Cancellation Summary" });
    await expect(summary).toHaveCount(0);
    const payment = page.getByRole("region", { name: "Payment", exact: true });
    await payment.locator("summary").filter({ hasText: /^Record payment$/ }).click();
    await payment.getByLabel("Amount received (€)").fill("87.59");
    await payment.getByLabel("Payment method").selectOption("cash");
    await payment.getByRole("button", { name: "Record payment", exact: true }).click();
    await expect(payment.getByRole("status")).toContainText("Payment recorded.");

    await page.locator("summary").filter({ hasText: "Review cancellation" }).click();
    await page.getByLabel("Booking status").selectOption("cancelled");
    await page.getByRole("button", { name: "Update status" }).click();
    await expect(page.getByText("Cancellation review", { exact: true })).toBeVisible();
    await expect(page.getByText(/refund recommendation|refund recommended/i)).toBeVisible();
    await page.getByLabel("Cancellation reason").fill("Customer requested cancellation.");
    await page.getByRole("button", { name: "Confirm cancellation" }).click();
    await expect(page.locator(".booking-status")).toHaveText("Cancelled");
    await expect(summary.getByText(recommendation, { exact: true })).toBeVisible();

    await page.reload();
    await expect(summary.getByText("€87.59", { exact: true })).toBeVisible();
    await expect(summary.getByText(recommendation, { exact: true })).toBeVisible();
    await expect(summary.getByText(policy, { exact: true })).toBeVisible();
    await expect(summary.locator("time")).toHaveAttribute("datetime", /^\d{4}-\d{2}-\d{2}T/);
    await expect(summary.getByText("Refund recommendation only. No automatic refund is issued.")).toBeVisible();
    await expect(summary.getByText(/refund (completed|pending)/i)).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test("marina staff can assign and reassign a suitable real berth", async ({ page }, testInfo) => {
    test.slow();
    const email = process.env.E2E_MARINA_STAFF_EMAIL ?? process.env.E2E_MARINA_EMAIL;
    const password = process.env.E2E_MARINA_PASSWORD;
    test.skip(!email || !password, "Requires invited marina credentials.");
    const today = new Date();
    const runOffset = (testInfo.project.name === "mobile" ? 16_000 : 6_000) + (Date.now() % 1_000);
    const arrival = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + runOffset));
    const departure = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + runOffset + 3));
    const isoDate = (value: Date) => value.toISOString().slice(0, 10);

    await page.goto("/login");
    await page.getByLabel("Email").fill(email!);
    await page.getByLabel("Password", { exact: true }).fill(password!);
    await page.getByRole("button", { name: "Sign In" }).click();
    await completeAdminMfa(page);
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto("/dashboard/bookings/new");
    await page.getByLabel("Arrival date", { exact: true }).fill(isoDate(arrival));
    await page.getByLabel("Departure date", { exact: true }).fill(isoDate(departure));
    await page.getByLabel("ETA", { exact: true }).fill("14:00");
    await page.getByLabel("ETD", { exact: true }).fill("10:00");
    await page.getByLabel("Customer name").fill(`Assignment E2E ${testInfo.project.name}`);
    await page.getByLabel("Email").fill(`assignment-${testInfo.project.name}@example.test`);
    await page.getByLabel("Phone").fill("+371 20000123");
    await page.locator("summary").filter({ hasText: "Optional vessel details" }).click();
    await page.getByLabel("Vessel name").fill("Assignment Test Vessel");
    await page.getByLabel("Length (m)").fill("8.5");
    await page.getByLabel("Beam (m)").fill("2.9");
    await page.getByLabel("Draft (m)").fill("1.5");
    await page.getByLabel("Booking total (€)").fill("60.00");
    await page.getByRole("button", { name: "Create booking" }).click();

    await expect(page).toHaveURL(/\/dashboard\/bookings\/[0-9a-f-]+$/, { timeout: 30_000 });
    const bookingReference = (await page.locator("h1").textContent())?.trim();
    expect(bookingReference).toMatch(/^BK-[A-Z0-9]{10}$/);
    await page.locator("summary").filter({ hasText: "Assign / reassign berth" }).click();
    await expect(page.getByText("Capacity-based / unassigned", { exact: true })).toBeVisible();

    await page.getByLabel("Suitable operational berth").selectOption("d5000000-0000-4000-8000-000000000002");
    await page.getByRole("button", { name: "Assign berth" }).click();
    await expect(page.getByText("Berth A-02 assigned.", { exact: true })).toBeVisible();
    await expect(page.locator(".assignment-status-line").getByText("Berth A-02", { exact: true })).toBeVisible();

    const extendedDeparture = new Date(departure);
    extendedDeparture.setUTCDate(extendedDeparture.getUTCDate() + 1);
    await page.locator("summary").filter({ hasText: "Edit booking details" }).click();
    await page.getByLabel("Departure date", { exact: true }).fill(isoDate(extendedDeparture));
    await page.getByLabel("ETA", { exact: true }).fill("15:15");
    await page.getByRole("button", { name: "Save booking changes" }).click();
    await expect(page.getByText(/changes saved.*current berth was revalidated and preserved/i)).toBeVisible();
    await expect(page.getByLabel("Departure date", { exact: true })).toHaveValue(isoDate(extendedDeparture));
    await expect(page.getByLabel("ETA", { exact: true })).toHaveValue("15:15");

    await page.getByLabel("Length (m)", { exact: true }).fill("10");
    await page.getByLabel("Beam (m)", { exact: true }).fill("3.2");
    await page.getByLabel("Draft (m)", { exact: true }).fill("1.7");
    await page.getByRole("button", { name: "Save booking changes" }).click();
    await expect(page.getByText(/current berth would become invalid/i)).toBeVisible();

    await page.getByLabel("Suitable operational berth").selectOption("d5000000-0000-4000-8000-000000000003");
    await page.getByRole("button", { name: "Reassign berth" }).click();
    await expect(page.getByText(/reassigned to berth A-03/i)).toBeVisible();
    await expect(page.locator(".assignment-history li")).toHaveCount(3);

    await page.goto("/dashboard/marina-map");
    await expect(page.getByRole("button", { name: "Berth A-03, Reserved" })).toBeVisible();
    await page.getByRole("button", { name: "Berth A-03, Reserved" }).click();
    const panel = page.getByRole("complementary", { name: "Berth A-03" });
    await expect(panel.locator("header").getByText("Reserved", { exact: true })).toBeVisible();
    await expect(panel.getByLabel("Operational status")).toHaveCount(0);
    const bookingLink = panel.getByRole("link", { name: new RegExp(bookingReference!) });
    await expect(bookingLink).toBeVisible();
    await bookingLink.click();

    await page.getByRole("button", { name: "Confirm check-in" }).click();
    await expect(page.locator(".booking-status")).toHaveText("Checked in");
    await expect(page.getByText(/checked in at berth A-03/i)).toBeVisible();

    await page.goto("/dashboard/marina-map");
    await expect(page.getByRole("button", { name: "Berth A-03, Occupied" })).toBeVisible();
    await page.getByRole("button", { name: "Berth A-03, Occupied" }).click();
    await expect(panel.locator("header").getByText("Occupied", { exact: true })).toBeVisible();
    await bookingLink.click();

    await page.getByRole("button", { name: "Confirm check-out" }).click();
    await expect(page.locator(".booking-status")).toHaveText("Checked out");
    await expect(page.getByText(/checked out from berth A-03/i)).toBeVisible();

    await page.goto("/dashboard/marina-map");
    await expect(page.getByRole("button", { name: "Berth A-03, Available" })).toBeVisible();
  });

  test("marina staff previews and confirms an extension with a required berth move", async ({ page }, testInfo) => {
    test.slow();
    const email = process.env.E2E_MARINA_STAFF_EMAIL ?? process.env.E2E_MARINA_EMAIL;
    const password = process.env.E2E_MARINA_PASSWORD;
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const secretKey = process.env.SUPABASE_SECRET_KEY;
    test.skip(!email || !password || !supabaseUrl || !secretKey, "Requires seeded marina credentials and the local server key.");
    const service = createClient(supabaseUrl!, secretKey!, { auth: { persistSession: false } });
    const today = new Date();
    const runOffset = (testInfo.project.name === "mobile" ? 28_000 : 18_000) + (Date.now() % 1_000);
    const arrival = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + runOffset));
    const departure = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + runOffset + 2));
    const extendedDeparture = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + runOffset + 4));
    const isoDate = (value: Date) => value.toISOString().slice(0, 10);
    let bookingId: string | null = null;
    let blockerId: string | null = null;

    try {
    await page.goto("/login");
    await page.getByLabel("Email").fill(email!);
    await page.getByLabel("Password", { exact: true }).fill(password!);
    await page.getByRole("button", { name: "Sign In" }).click();
    await completeAdminMfa(page);
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto("/dashboard/bookings/new");
    await page.getByLabel("Arrival date", { exact: true }).fill(isoDate(arrival));
    await page.getByLabel("Departure date", { exact: true }).fill(isoDate(departure));
    await page.getByLabel("ETA", { exact: true }).fill("14:00");
    await page.getByLabel("ETD", { exact: true }).fill("10:00");
    await page.getByLabel("Customer name").fill(`Extension E2E ${testInfo.project.name}`);
    await page.getByLabel("Email").fill(`extension-${testInfo.project.name}@example.test`);
    await page.getByLabel("Phone").fill("+371 20000404");
    await page.locator("summary").filter({ hasText: "Optional vessel details" }).click();
    await page.getByLabel("Vessel name").fill("Extension Test Vessel");
    await page.getByLabel("Length (m)").fill("8.5");
    await page.getByLabel("Beam (m)").fill("2.9");
    await page.getByLabel("Draft (m)").fill("1.5");
    await page.getByLabel("Booking total (€)").fill("60.00");
    await page.getByRole("button", { name: "Create booking" }).click();
    await expect(page).toHaveURL(/\/dashboard\/bookings\/[0-9a-f-]+$/, { timeout: 30_000 });
    bookingId = page.url().split("/").at(-1)!;
    await page.locator("summary").filter({ hasText: "Assign / reassign berth" }).click();
    await page.getByLabel("Suitable operational berth").selectOption("d5000000-0000-4000-8000-000000000002");
    await page.getByRole("button", { name: "Assign berth" }).click();
    await expect(page.getByText("Berth A-02 assigned.", { exact: true })).toBeVisible();

    blockerId = crypto.randomUUID();
    const blockerInsert = await service.from("bookings").insert({
      id: blockerId,
      marina_id: "d1000000-0000-4000-8000-000000000001",
      arrival_date: isoDate(departure),
      departure_date: isoDate(extendedDeparture),
      eta: "14:00",
      etd: "10:00",
      customer_name: "Extension blocker",
      customer_email: `extension-blocker-${blockerId}@example.test`,
      customer_phone: "+371 20000405",
      vessel_name: "Blocker",
      vessel_length_m: 8.5,
      vessel_beam_m: 2.9,
      vessel_draft_m: 1.5,
      status: "confirmed",
    });
    expect(blockerInsert.error).toBeNull();
    const blockerAssignment = await service.from("booking_berth_assignments").insert({
      marina_id: "d1000000-0000-4000-8000-000000000001",
      booking_id: blockerId,
      berth_id: "d5000000-0000-4000-8000-000000000002",
      arrival_date: isoDate(departure),
      departure_date: isoDate(extendedDeparture),
    });
    expect(blockerAssignment.error).toBeNull();

    await page.locator("summary").filter({ hasText: "Extend stay / berth moves" }).click();
    await page.getByLabel("New departure date", { exact: true }).fill(isoDate(extendedDeparture));
    await page.getByRole("button", { name: "Preview extension" }).click();
    await expect(page.getByText(/berth A-02 cannot serve the added nights/i)).toBeVisible();
    await expect(page.getByText(`Move required after ${isoDate(departure)}`, { exact: true })).toBeVisible();
    await page.getByLabel("Planned move berth").selectOption("d5000000-0000-4000-8000-000000000003");
    await page.getByRole("button", { name: "Confirm extension and move" }).click();
    await expect(page.getByText(/planned move from berth A-02 to A-03 confirmed/i)).toBeVisible();
    await expect(page.getByText(isoDate(extendedDeparture), { exact: true }).first()).toBeVisible();

    const schedule = await service
      .from("booking_berth_assignments")
      .select("berth_id,arrival_date,departure_date,assignment_kind")
      .eq("booking_id", bookingId)
      .is("ended_at", null)
      .order("arrival_date");
    expect(schedule.error).toBeNull();
    expect(schedule.data).toEqual([
      expect.objectContaining({ berth_id: "d5000000-0000-4000-8000-000000000002", assignment_kind: "stay", departure_date: isoDate(departure) }),
      expect.objectContaining({ berth_id: "d5000000-0000-4000-8000-000000000003", assignment_kind: "planned_move", arrival_date: isoDate(departure), departure_date: isoDate(extendedDeparture) }),
    ]);
    } finally {
      const cleanupIds = [bookingId, blockerId].filter((value): value is string => value !== null);
      if (cleanupIds.length > 0) {
        const balances = await service.from("booking_payment_balances").delete().in("booking_id", cleanupIds);
        expect(balances.error).toBeNull();
        const cleanup = await service.from("bookings").delete().in("id", cleanupIds);
        expect(cleanup.error).toBeNull();
      }
    }
  });

  test("marina user can create and manage a manual booking", async ({ page }, testInfo) => {
    const email = process.env.E2E_MARINA_EMAIL;
    const password = process.env.E2E_MARINA_PASSWORD;
    test.skip(!email || !password, "Requires invited marina credentials.");
    const guestName = `E2E Transit Guest ${Date.now().toString().slice(-6)}`;
    const today = new Date();
    const projectOffset = testInfo.project.name === "mobile" ? 12_000 : 2_000;
    const runOffset = projectOffset + (Date.now() % 1_000);
    const arrival = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + runOffset));
    const departure = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + runOffset + 3));
    const isoDate = (value: Date) => value.toISOString().slice(0, 10);

    await page.goto("/login");
    await page.getByLabel("Email").fill(email!);
    await page.getByLabel("Password", { exact: true }).fill(password!);
    await page.getByRole("button", { name: "Sign In" }).click();
    await completeAdminMfa(page);
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.goto("/dashboard/bookings");
    await expect(page.getByRole("heading", { name: "Bookings", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Create booking" }).click();
    await page.getByLabel("Arrival date", { exact: true }).fill(isoDate(arrival));
    await page.getByLabel("Departure date", { exact: true }).fill(isoDate(departure));
    await page.getByLabel("ETA", { exact: true }).fill("14:00");
    await page.getByLabel("ETD", { exact: true }).fill("10:00");
    await page.getByLabel("Customer name").fill(guestName);
    await page.getByLabel("Email").fill("transit@example.test");
    await page.getByLabel("Phone").fill("+371 20000009");
    await page.locator("summary").filter({ hasText: "Optional vessel details" }).click();
    await page.getByLabel("Vessel name").fill("Test Aurora");
    await page.getByLabel("Length (m)").fill("9.5");
    await page.getByLabel("Beam (m)").fill("3.1");
    await page.getByLabel("Draft (m)").fill("1.7");
    await page.getByLabel("Booking total (€)").fill("60.00");
    await page.getByRole("button", { name: "Create booking" }).click();

    await expect(page).toHaveURL(/\/dashboard\/bookings\/[0-9a-f-]+$/);
    await expect(page.locator("h1")).toHaveText(/^BK-[A-Z0-9]{10}$/);
    const bookingHeader = page.locator("header").filter({ has: page.getByRole("heading", { level: 1 }) });
    await expect(bookingHeader.getByText(guestName, { exact: true })).toBeVisible();
    await expect(bookingHeader.getByText("Test Aurora", { exact: true })).toBeVisible();
    await page.locator("summary").filter({ hasText: "Booking record" }).click();
    await expect(page.getByRole("region", { name: "Booking records" }).getByText("Manual", { exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Stay window" })).toContainText("3 nights");

    const bookingUrl = page.url();
    await page.goto("/dashboard");
    await expect(page.locator(".overview-activity-panel")).toContainText(guestName);
    await page.goto(bookingUrl);

    await page.getByLabel(/exceptional check-in without an assigned berth/i).check();
    await page.getByRole("button", { name: "Confirm check-in" }).click();
    await expect(page.locator(".booking-status")).toHaveText("Checked in");

    await page.getByRole("link", { name: "Back to bookings" }).click();
    await expect(page).toHaveURL(/\/dashboard\/bookings$/);
    await expect(page.getByRole("row").filter({ hasText: guestName }).getByText(guestName, { exact: true })).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: guestName }).locator(".booking-status")).toHaveText("Checked in");

    await page.getByRole("link", { name: "Create booking" }).click();
    await page.getByLabel("Arrival date", { exact: true }).fill(isoDate(arrival));
    await page.getByLabel("Departure date", { exact: true }).fill(isoDate(departure));
    await page.getByLabel("ETA").fill("16:00");
    await page.getByLabel("ETD").fill("08:00");
    await page.getByLabel("Customer name").fill("Scarce Large Berth Guest");
    await page.getByLabel("Email").fill("large-one@example.test");
    await page.getByLabel("Phone").fill("+371 20000011");
    await page.locator("summary").filter({ hasText: "Optional vessel details" }).click();
    await page.getByLabel("Vessel name").fill("Large One");
    await page.getByLabel("Length (m)").fill("19");
    await page.getByLabel("Beam (m)").fill("5.8");
    await page.getByLabel("Draft (m)").fill("3.1");
    await page.getByLabel("Booking total (€)").fill("120.00");
    await page.getByRole("button", { name: "Create booking" }).click();
    await expect(page).toHaveURL(/\/dashboard\/bookings\/[0-9a-f-]+$/);
    await expect(bookingHeader.getByText("Large One", { exact: true })).toBeVisible();

    await page.getByRole("link", { name: "Back to bookings" }).click();
    await page.getByRole("link", { name: "Create booking" }).click();
    await page.getByLabel("Arrival date", { exact: true }).fill(isoDate(arrival));
    await page.getByLabel("Departure date", { exact: true }).fill(isoDate(departure));
    await page.getByLabel("ETA").fill("17:00");
    await page.getByLabel("ETD").fill("09:00");
    await page.getByLabel("Customer name").fill("Competing Large Berth Guest");
    await page.getByLabel("Email").fill("large-two@example.test");
    await page.getByLabel("Phone").fill("+371 20000012");
    await page.locator("summary").filter({ hasText: "Optional vessel details" }).click();
    await page.getByLabel("Vessel name").fill("Large Two");
    await page.getByLabel("Length (m)").fill("19");
    await page.getByLabel("Beam (m)").fill("5.8");
    await page.getByLabel("Draft (m)").fill("3.1");
    await page.getByLabel("Booking total (€)").fill("120.00");
    await page.getByRole("button", { name: "Create booking" }).click();
    await expect(page.getByText(
      "No safe berth capacity is available for this vessel and stay.",
      { exact: true },
    )).toBeVisible();

    await page.goto("/dashboard/bookings/new");
    await page.getByLabel("Arrival date", { exact: true }).fill(isoDate(arrival));
    await page.getByLabel("Departure date", { exact: true }).fill(isoDate(departure));
    await page.getByLabel("ETA").fill("15:00");
    await page.getByLabel("ETD").fill("09:00");
    await page.getByLabel("Customer name").fill("Oversize Vessel Guest");
    await page.getByLabel("Email").fill("oversize@example.test");
    await page.getByLabel("Phone").fill("+371 20000010");
    await page.getByLabel("Length (m)").fill("99");
    await page.getByLabel("Beam (m)").fill("20");
    await page.getByLabel("Draft (m)").fill("10");
    await page.getByLabel("Booking total (€)").fill("120.00");
    await page.getByRole("button", { name: "Create booking" }).click();
    await expect(page.getByText(
      "No safe berth capacity is available for this vessel and stay.",
      { exact: true },
    )).toBeVisible();
  });
});
