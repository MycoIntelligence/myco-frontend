"use client";

import { useRouter } from "next/navigation";
import { type ReactNode } from "react";
import { trialLoginHref, trialResumeHref } from "@/lib/account-paths";
import { useWebsiteSession } from "./website-session";
import "./trial-request.css";

/** Routes the primary trial CTA to dashboard SSO handoff for signed-in users or login first. */
export function TrialRequestButton({
  className,
  children,
  beam,
}: {
  className: string;
  children?: ReactNode;
  beam?: ReactNode;
}) {
  const profile = useWebsiteSession();
  const router = useRouter();
  const isOnboarded = profile?.onboarded === true;

  function handleClick() {
    if (!profile) {
      router.push(trialLoginHref);
      return;
    }

    window.location.assign(trialResumeHref);
  }

  return (
    <button
      type="button"
      className={`trial-request-button ${className}`}
      onClick={handleClick}
    >
      {children ?? (
        <>
          {isOnboarded ? "Go to dashboard" : "Request a free trial"} <span aria-hidden="true">→</span>
        </>
      )}
      {beam}
    </button>
  );
}
