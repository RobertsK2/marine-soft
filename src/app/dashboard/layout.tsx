import { Suspense, type ReactNode } from "react";
import { AdminFrame } from "@/components/admin-sidebar";
import { MarinaSetup } from "@/components/admin/overview/marina-setup";
import { InitialLoading } from "@/components/loading/initial-loading";
import { getAuthorizationContext } from "@/lib/auth/session";

async function DashboardShell({ children }: { children: ReactNode }) {
  // Navigation identity only. Each page retains its own authorization and redirects.
  const context = await getAuthorizationContext();
  const marinaSetup = context?.role === "marina_admin" ? (
    <Suspense fallback={null}><MarinaSetup marinaId={context.marinaId} /></Suspense>
  ) : null;
  return <AdminFrame context={context} marinaSetup={marinaSetup}>{children}</AdminFrame>;
}

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return <Suspense fallback={<InitialLoading />}><DashboardShell>{children}</DashboardShell></Suspense>;
}
