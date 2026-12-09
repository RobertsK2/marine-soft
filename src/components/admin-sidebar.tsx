"use client";

import { Anchor, Banknote, CalendarDays, LayoutDashboard, LogOut, Map, Rows3, Settings } from "lucide-react";
import Image from "next/image";
import { DashboardNavigation, GuardedLink as Link, useDashboardNavigation } from "./dashboard-navigation";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { logoutAction } from "@/app/auth/actions";
import type { AuthorizationContext } from "@/types/auth";
import shellStyles from "@/app/dashboard/overview.module.css";
import inventoryStyles from "@/components/berths/berths-inventory.module.css";

type SidebarContext = Pick<AuthorizationContext, "email" | "role" | "marinaName" | "organizationName"> | null;

export function AdminFrame({ context, children, marinaSetup }: {
  context: SidebarContext;
  children: ReactNode;
  marinaSetup?: ReactNode;
}) {
  const pathname = usePathname();
  return <DashboardNavigation><div className={`app-shell admin-layout ${shellStyles.overview}${pathname === "/dashboard/berths" ? ` ${inventoryStyles.shell}` : ""}`}>
    <AdminSidebar context={context} marinaSetup={marinaSetup} />
    <div className="admin-content">{children}</div>
  </div></DashboardNavigation>;
}

function AdminSidebar({ context, marinaSetup }: { context: SidebarContext; marinaSetup?: ReactNode }) {
  const pathname = usePathname();
  const { block } = useDashboardNavigation();
  const activePage = pathname.startsWith("/dashboard/settings") || pathname.startsWith("/dashboard/audit") ? "settings"
    : pathname.startsWith("/dashboard/bookings") ? "bookings"
    : pathname.startsWith("/dashboard/berths") ? "berths"
    : pathname.startsWith("/dashboard/marina-map") ? "map"
    : pathname.startsWith("/dashboard/payments") ? "payments" : "overview";
  return (
      <header className="app-bar">
        <Link className="brand" href="/dashboard" aria-label="Go to Overview">
          <Image className={shellStyles.sidebarLogo} src="/brand/berthio_horizontal.svg" alt="Berthio" width={160} height={50} unoptimized />
        </Link>
        <nav aria-label="Marina administration" className="app-nav">
          <Link href="/dashboard" aria-current={activePage === "overview" ? "page" : undefined}>
            <LayoutDashboard size={15} aria-hidden="true" />
            Overview
          </Link>
          <Link href="/dashboard/bookings" aria-current={activePage === "bookings" ? "page" : undefined}>
            <CalendarDays size={15} aria-hidden="true" />
            Bookings
          </Link>
          <Link href="/dashboard/berths" aria-current={activePage === "berths" ? "page" : undefined}>
            <Rows3 size={15} aria-hidden="true" />
            Berths
          </Link>
          <Link href="/dashboard/marina-map" aria-current={activePage === "map" ? "page" : undefined}>
            <Map size={15} aria-hidden="true" />
            Berth Map
          </Link>
          <Link href="/dashboard/payments" aria-current={activePage === "payments" ? "page" : undefined}>
            <Banknote size={15} aria-hidden="true" />
            Payments
          </Link>
          {context?.role === "marina_admin" ? (
            <Link href="/dashboard/settings" aria-current={activePage === "settings" ? "page" : undefined}>
              <Settings size={15} aria-hidden="true" />
              Settings
            </Link>
          ) : null}
        </nav>
        <div className="app-user">
          {marinaSetup}
          {context ? <div className="overview-tenant"><Anchor size={22} aria-hidden="true" /><span>{context.marinaName}<small>{context.organizationName}</small></span></div> : null}
          {context ? <span>{context.email ?? "Marina user"}</span> : null}
          <form action={logoutAction} onSubmit={event => {
            const form = event.currentTarget;
            if (block(() => form.requestSubmit())) event.preventDefault();
          }}>
            <button className="button button-quiet" type="submit">
              <LogOut size={16} aria-hidden="true" />
              Log out
            </button>
          </form>
        </div>
      </header>
  );
}
