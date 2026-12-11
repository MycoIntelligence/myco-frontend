"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import {
  getDashboardEntryUrl,
  getDashboardRegisterUrl,
  trialLoginHref,
  trialResumeHref,
} from "@/lib/account-paths";
import { captureMarketingEvent } from "@/lib/marketing-analytics";
import {
  fetchDeviceWorkspaceHint,
  hasWorkspaceActiveCookie,
  resolveWebsiteWorkspace,
  useWebsiteWorkspace,
  type WebsiteWorkspaceState,
} from "./website-session";
import "./trial-request.css";

export type TrialCtaTarget = {
  type: "dashboard" | "register" | "handoff" | "login";
  href: string;
  hasWorkspace: boolean;
};

function targetForWorkspace(hasWorkspace: boolean, dashboardUrl: string): TrialCtaTarget {
  const cleanUrl = dashboardUrl.trim().replace(/\/+$/, "");
  if (cleanUrl) {
    return hasWorkspace
      ? { type: "dashboard", href: getDashboardEntryUrl(cleanUrl), hasWorkspace: true }
      : { type: "register", href: getDashboardRegisterUrl(cleanUrl), hasWorkspace: false };
  }
  return hasWorkspace
    ? { type: "handoff", href: trialResumeHref, hasWorkspace: true }
    : { type: "login", href: trialLoginHref, hasWorkspace: false };
}

/**
 * Resolves the primary CTA destination using two-layer workspace detection
 * (shared `myco_workspace_active=1` cookie first, then dashboard `device-hint` fallback).
 */
export async function resolveTrialCtaDestination(
  state: WebsiteWorkspaceState,
  resolveWorkspace: () => Promise<WebsiteWorkspaceState> = resolveWebsiteWorkspace
): Promise<TrialCtaTarget> {
  const cookieActive = hasWorkspaceActiveCookie();
  if (cookieActive && state.dashboardUrl) {
    return targetForWorkspace(true, state.dashboardUrl);
  }
  if (state.resolved) {
    const active = cookieActive || state.workspaceActive || state.profile?.onboarded === true;
    return targetForWorkspace(active, state.dashboardUrl);
  }
  const resolved = await resolveWorkspace();
  const active = cookieActive || resolved.workspaceActive || resolved.profile?.onboarded === true;
  return targetForWorkspace(active, resolved.dashboardUrl || state.dashboardUrl);
}

export { fetchDeviceWorkspaceHint, hasWorkspaceActiveCookie };

/** Routes the primary CTA to Dashboard for active workspaces or Dashboard registration for new trials. */
export function TrialRequestButton({
  className,
  children,
  beam,
}: {
  className: string;
  children?: ReactNode;
  beam?: ReactNode;
}) {
  const workspace = useWebsiteWorkspace();
  const router = useRouter();
  const [resolving, setResolving] = useState(false);
  const pendingRef = useRef(false);
  const hasWorkspace = workspace.workspaceActive || workspace.profile?.onboarded === true;

  async function handleClick() {
    if (pendingRef.current) return;
    pendingRef.current = true;
    if (!workspace.resolved) setResolving(true);
    try {
      const target = await resolveTrialCtaDestination(workspace);
      captureMarketingEvent("trial_cta_clicked", { destination: target.type, onboarded: hasWorkspace });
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
      aria-busy={resolving || undefined}
      onClick={() => void handleClick()}
    >
      {children ?? (
        <>
          {hasWorkspace ? "Go to Dashboard" : "Start Free Trial"} <span aria-hidden="true">→</span>
        </>
      )}
      {beam}
    </button>
  );
}
