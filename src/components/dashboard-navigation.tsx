"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, type ComponentProps, type ReactNode } from "react";
import styles from "@/components/pricing/pricing-settings.module.css";

type DraftGuard = { discard: () => void; saving: boolean };
type NavigationGuard = {
  setDraft: (draft: DraftGuard | null) => void;
  block: (navigate: () => void) => boolean;
};
const Guard = createContext<NavigationGuard>({ setDraft: () => {}, block: () => false });

export function DashboardNavigation({ children }: { children: ReactNode }) {
  const draft = useRef<DraftGuard | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const leave = useRef<(() => void) | null>(null);
  const setDraft = useCallback((value: DraftGuard | null) => { draft.current = value; }, []);
  const block = useCallback((navigate: () => void) => {
    if (!draft.current) return false;
    // A submitted transaction can no longer be discarded.
    if (draft.current.saving) return true;
    leave.current = navigate;
    dialog.current?.showModal();
    return true;
  }, []);
  useEffect(() => {
    // Browsers decide whether a history traversal can be cancelled.
    type Traversal = Event & { navigationType: string; destination: { key: string; url: string } };
    const navigation = (window as Window & { navigation?: EventTarget & { traverseTo(key: string): void } }).navigation;
    function handleTraversal(event: Event) {
      const { navigationType, destination } = event as Traversal;
      if (navigationType === "traverse" && event.cancelable && new URL(destination.url).pathname !== location.pathname
          && block(() => navigation?.traverseTo(destination.key))) event.preventDefault();
    }
    navigation?.addEventListener("navigate", handleTraversal);
    return () => navigation?.removeEventListener("navigate", handleTraversal);
  }, [block]);
  return <Guard.Provider value={{ setDraft, block }}>{children}
    <dialog ref={dialog} className={styles.leaveDialog} aria-labelledby="unsaved-heading" aria-describedby="unsaved-description"
      onClose={() => { leave.current = null; }}>
      <h2 id="unsaved-heading">Unsaved changes</h2>
      <p id="unsaved-description">You have unsaved changes. Leaving this page will discard them.</p>
      <button type="button" autoFocus onClick={() => dialog.current?.close()}>Stay on page</button>
      <button type="button" onClick={() => {
        const navigate = leave.current;
        draft.current?.discard();
        draft.current = null;
        dialog.current?.close();
        navigate?.();
      }}>Discard changes</button>
    </dialog>
  </Guard.Provider>;
}

export function useDirtyNavigation(dirty: boolean, discard: () => void, saving: boolean) {
  const { setDraft } = useContext(Guard);
  useEffect(() => {
    if (!dirty && !saving) return;
    setDraft({ discard, saving });
    function warn(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = ""; }
    window.addEventListener("beforeunload", warn);
    return () => { setDraft(null); window.removeEventListener("beforeunload", warn); };
  }, [setDraft, dirty, discard, saving]);
}

export function GuardedLink({ href, onNavigate, ...props }: ComponentProps<typeof Link> & { href: string }) {
  const { block } = useContext(Guard);
  const router = useRouter();
  return <Link {...props} href={href} onNavigate={event => {
    if (new URL(href, location.href).pathname !== location.pathname && block(() => {
      let cancelled = false;
      onNavigate?.({ preventDefault: () => { cancelled = true; } });
      if (cancelled) return;
      if (props.replace) router.replace(href, { scroll: props.scroll });
      else router.push(href, { scroll: props.scroll });
    })) {
      event.preventDefault();
      return;
    }
    onNavigate?.(event);
  }} />;
}

export function useDashboardNavigation() { return useContext(Guard); }
