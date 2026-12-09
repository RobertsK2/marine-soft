import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import { MarinaSetup } from "@/components/admin/overview/marina-setup";

const mocks = vi.hoisted(() => ({ profile: vi.fn(), progress: vi.fn(), count: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => ({}) }));
vi.mock("@/domain/berths/repository", () => ({ countBerths: mocks.count }));
vi.mock("@/domain/marina-profile/repository", () => ({ getMarinaProfile: mocks.profile }));
vi.mock("@/domain/onboarding/repository", () => ({ getOnboardingProgress: mocks.progress }));
vi.mock("@/lib/monitoring/server", () => ({ captureServerError: vi.fn() }));
vi.mock("@/app/dashboard/onboarding-actions", () => ({ setChecklistDismissed: vi.fn() }));
vi.mock("@/components/dashboard-navigation", () => ({
  GuardedLink: ({ children, href }: { children: ReactNode; href: string }) => createElement("a", { href }, children),
}));
vi.mock("@/components/admin/overview/setup-action-form", () => ({
  SetupActionForm: ({ label }: { label: string }) => createElement("button", null, label),
}));
vi.mock("@/components/admin/overview/marina-setup-panel", () => ({
  MarinaSetupPanel: () => createElement("div", null, "Marina setup sidebar"),
}));

const complete = { pricing_reviewed_at: "saved", payments_reviewed_at: "saved", rehearsal_id: "saved", dismissed_at: null };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.profile.mockResolvedValue({ name: "Marina", slug: "marina", timezone: "Europe/Riga", public_description: "Harbour" });
  mocks.progress.mockResolvedValue(complete);
  mocks.count.mockResolvedValue(1);
});

it.each([null, "dismissed"])("renders no completed sidebar markup regardless of dismissal (%s)", async dismissed_at => {
  mocks.progress.mockResolvedValue({ ...complete, dismissed_at });
  expect(await MarinaSetup({ marinaId: "A" })).toBeNull();
});
it("keeps all five completed steps available through Settings", async () => {
  const html = renderToStaticMarkup(await MarinaSetup({ marinaId: "A", location: "settings" }));
  expect(html).toContain("5 of 5 completed");
  expect(html.match(/<li>/g)).toHaveLength(5);
  expect(html).not.toContain("Show setup checklist");
});
it("keeps incomplete setup visible and dismissed incomplete setup restorable", async () => {
  mocks.progress.mockResolvedValue({ ...complete, rehearsal_id: null });
  expect(renderToStaticMarkup(await MarinaSetup({ marinaId: "A" }))).toContain("Marina setup sidebar");
  mocks.progress.mockResolvedValue({ ...complete, rehearsal_id: null, dismissed_at: "dismissed" });
  expect(renderToStaticMarkup(await MarinaSetup({ marinaId: "A" }))).toContain("Show setup checklist");
  const html = renderToStaticMarkup(await MarinaSetup({ marinaId: "A", location: "settings" }));
  expect(html).toContain("4 of 5 completed");
  expect(html).toContain("Show setup checklist");
  expect(mocks.profile).toHaveBeenLastCalledWith({}, "A");
  expect(mocks.progress).toHaveBeenLastCalledWith({}, "A");
  expect(mocks.count).toHaveBeenLastCalledWith({}, "A");
});
