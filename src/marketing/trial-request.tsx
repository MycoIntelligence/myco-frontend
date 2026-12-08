"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { trialLoginHref, trialResumeHref } from "@/lib/account-paths";
import { captureMarketingEvent } from "@/lib/marketing-analytics";
import { setWebsiteSessionProfile, useWebsiteSession, type WebsiteProfile } from "./website-session";
import "./trial-request.css";

/** Resolves the trial CTA destination, waiting for session lookup when `profile` is still loading (`undefined`). */
export async function resolveTrialCtaDestination(
  profile: WebsiteProfile | null | undefined,
  fetchSession: () => Promise<WebsiteProfile | null>
): Promise<{ type: "handoff" | "login"; href: string }> {
  if (profile === null) return { type: "login", href: trialLoginHref };
  if (profile) return { type: "handoff", href: trialResumeHref };
  const resolved = await fetchSession();
  return resolved ? { type: "handoff", href: trialResumeHref } : { type: "login", href: trialLoginHref };
}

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
  const [resolving, setResolving] = useState(false);
  const pendingRef = useRef(false);
  const isOnboarded = profile?.onboarded === true;

  async function handleClick() {
    if (pendingRef.current) return;
    pendingRef.current = true;
    if (profile === undefined) setResolving(true);
    try {
      const target = await resolveTrialCtaDestination(profile, async () => {
        try {
          const response = await fetch("/api/website-session", { cache: "no-store" });
          const data = response.ok ? ((await response.json()) as { profile?: WebsiteProfile | null }) : { profile: null };
          const nextProfile = data.profile ?? null;
          setWebsiteSessionProfile(nextProfile);
          return nextProfile;
        } catch {
          return null;
        }
      });
      captureMarketingEvent("trial_cta_clicked", { destination: target.type, onboarded: isOnboarded });
      if (target.type === "login") {
        router.push(target.href);
        return;
      }
      window.location.assign(target.href);
    } finally {
      pendingRef.current = false;
      setResolving(false);
    }
  }

  return (
    <button
      type="button"
      className={`trial-request-button ${className}`}
      disabled={resolving}
      aria-busy={profile === undefined || resolving || undefined}
      onClick={() => void handleClick()}
    >
      {children ?? (
        <>
          {isOnboarded ? "Go to dashboard" : "Start a free trial"} <span aria-hidden="true">→</span>
        </>
      )}
      {beam}
    </button>
  );
}
