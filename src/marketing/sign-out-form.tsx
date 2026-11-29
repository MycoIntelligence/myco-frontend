"use client";

import { useFormStatus } from "react-dom";
import { signOut } from "@/app/(marketing)/auth/actions";
import { setWebsiteSessionProfile } from "./website-session";
import styles from "./account.module.css";

function SignOutSubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button className={styles.textButton} type="submit" disabled={pending}>
      {pending ? "Signing out…" : "Sign out"}
    </button>
  );
}

export function SignOutForm() {
  return (
    <form
      action={signOut}
      className={styles.switch}
      onSubmit={() => {
        setWebsiteSessionProfile(null);
        void import("@/lib/firebase/client").then((mod) => mod.logoutFirebase()).catch(() => undefined);
      }}
    >
      <SignOutSubmitButton />
    </form>
  );
}
