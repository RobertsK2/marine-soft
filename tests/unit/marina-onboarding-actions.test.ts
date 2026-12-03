import { beforeEach, describe, expect, it, vi } from "vitest";
import { revalidatePath } from "next/cache";
import { confirmSetup, createBookingRehearsal, setChecklistDismissed } from "@/app/dashboard/onboarding-actions";
import { getAuthorizationContext } from "@/lib/auth/session";
import { createPrivilegedClient } from "@/lib/supabase/privileged";

const { getClaims, rpc } = vi.hoisted(() => ({ getClaims: vi.fn(), rpc: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ getAuthorizationContext: vi.fn() }));
vi.mock("@/lib/supabase/privileged", () => ({ createPrivilegedClient: vi.fn(() => ({ rpc })) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => ({ auth: { getClaims } }) }));
vi.mock("@/lib/monitoring/server", () => ({ captureServerError: vi.fn() }));

const admin = {
  userId: "admin", email: null, role: "marina_admin" as const, marinaId: "marina",
  organizationId: "organization", organizationName: "Organization",
  marinaName: "Marina", marinaSlug: "marina", timezone: "Europe/Riga",
};
const version = "2026-11-27T00:00:00.123456Z";
const methods = { online: true, atMarina: false };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getAuthorizationContext).mockResolvedValue(admin);
  getClaims.mockResolvedValue({ data: { claims: { sub: admin.userId, aal: "aal2" } }, error: null });
});

describe("onboarding action authorization", () => {
  it.each(["unauthenticated", "staff", "AAL1", "mismatched identity"])("rejects %s before privileged access", async (caller) => {
    if (caller === "unauthenticated") vi.mocked(getAuthorizationContext).mockResolvedValue(null);
    if (caller === "staff") vi.mocked(getAuthorizationContext).mockResolvedValue({ ...admin, role: "marina_staff" });
    if (caller === "AAL1") getClaims.mockResolvedValue({ data: { claims: { sub: admin.userId, aal: "aal1" } }, error: null });
    if (caller === "mismatched identity") getClaims.mockResolvedValue({ data: { claims: { sub: "other", aal: "aal2" } }, error: null });

    for (const result of await Promise.all([
      confirmSetup("payments", version, methods),
      setChecklistDismissed(true),
      createBookingRehearsal({ status: "idle" }, new FormData()),
    ])) {
      expect(result).toEqual({ status: "error", message: "Verified marina admin access is required." });
    }
    expect(createPrivilegedClient).not.toHaveBeenCalled();
  });
});

it("passes the exact reviewed version and server-resolved tenant to the RPC", async () => {
  rpc.mockResolvedValue({ data: "saved", error: null });
  expect(await confirmSetup("payments", version, methods)).toEqual({ status: "success" });
  expect(rpc).toHaveBeenCalledExactlyOnceWith("confirm_marina_onboarding_step", {
    target_marina_id: admin.marinaId,
    target_actor_id: admin.userId,
    target_step: "payments",
    expected_updated_at: version,
    expected_configuration: methods,
  });
  expect(revalidatePath).toHaveBeenCalledWith("/dashboard");
  expect(revalidatePath).toHaveBeenCalledWith("/dashboard/settings/pricing");
});

it("reports a stale confirmation without reporting success or refreshing setup", async () => {
  rpc.mockResolvedValue({ data: "stale", error: null });
  expect(await confirmSetup("payments", version, methods)).toEqual({
    status: "error", message: "Settings changed. Reload and review the saved settings before confirming.",
  });
  expect(revalidatePath).not.toHaveBeenCalled();
});
