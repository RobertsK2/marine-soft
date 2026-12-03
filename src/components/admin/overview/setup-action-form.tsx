"use client";

import { useActionState } from "react";
import type { SetupActionState } from "@/domain/onboarding/model";
import styles from "./marina-setup.module.css";

const initialState: SetupActionState = { status: "idle" };

export function SetupActionForm({ action, label, disabled }: {
  action: () => Promise<SetupActionState>;
  label: string;
  disabled?: boolean;
}) {
  const [state, submit, pending] = useActionState(action, initialState);
  return (
    <form action={submit} className={styles.action}>
      <button type="submit" disabled={disabled || pending}>{pending ? "Saving…" : label}</button>
      {state.message ? <span role="alert">{state.message}</span> : null}
    </form>
  );
}
