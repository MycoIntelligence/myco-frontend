"use client";

import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { getMycoDashboardUrl } from "@/lib/account-paths";
import { getBrowserDeviceFingerprint } from "@/lib/device-fingerprint";
import { setMarketingAnalyticsUser } from "@/lib/marketing-analytics";

export type WebsiteProfile = { id?: string; name: string; onboarded?: boolean };

export type WebsiteWorkspaceState = {
  profile: WebsiteProfile | null | undefined;
  workspaceActive: boolean;
  dashboardUrl: string;
  resolved: boolean;
};

type CachedWorkspace = {
  profile: WebsiteProfile | null;
  workspaceActive: boolean;
  viaCookie?: boolean;
  dashboardUrl: string;
  fresh: boolean;
};

const SESSION_CACHE_KEY = "myco.websiteSession.v3";
const SESSION_CACHE_TTL_MS = 60_000;
const FOCUS_REFRESH_COOLDOWN_MS = 30_000;
const UNONBOARDED_FOCUS_COOLDOWN_MS = 5_000;
const DEVICE_HINT_TIMEOUT_MS = 3_000;
const NEGATIVE_DEVICE_HINT_TTL_MS = 30_000;
const UNSUPPORTED_DEVICE_HINT_TTL_MS = 5 * 60_000;
const SESSION_EVENT = "myco:website-session";

let negativeDeviceHintUntil = 0;
const unsupportedDeviceHintUntil = new Map<string, number>();

const defaultWorkspaceState: WebsiteWorkspaceState = {
  profile: undefined,
  workspaceActive: false,
  dashboardUrl: getMycoDashboardUrl(),
  resolved: false,
};

const WebsiteWorkspaceContext = createContext<WebsiteWorkspaceState>(defaultWorkspaceState);

function normalizeDashboardUrl(raw?: string | null): string {
  return typeof raw === "string" ? raw.trim().replace(/\/+$/, "") : "";
}

/** Reads the shared non-HttpOnly `myco_workspace_active=1` cookie when present in the browser. */
export function hasWorkspaceActiveCookie(): boolean {
  if (typeof document === "undefined") return false;
  return document.cookie.split(";").some((part) => part.trim() === "myco_workspace_active=1");
}

export type DeviceHintResult = "active" | "none" | "error";

/** Queries the dashboard device-hint endpoint with explicit distinction between empty and failed lookups. */
export async function fetchDeviceWorkspaceHintResult(
  targetDashboardUrl: string,
  signal?: AbortSignal
): Promise<DeviceHintResult> {
  const cleanUrl = normalizeDashboardUrl(targetDashboardUrl);
  if (!cleanUrl || signal?.aborted) return "error";

  const suppressedUntil = unsupportedDeviceHintUntil.get(cleanUrl) || 0;
  if (suppressedUntil > Date.now()) return "error";

  const fp = await getBrowserDeviceFingerprint();
  if (!fp || signal?.aborted) return "error";

  const timeoutController = new AbortController();
  const onAbort = () => timeoutController.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => timeoutController.abort(), DEVICE_HINT_TIMEOUT_MS);

  try {
    const response = await fetch(`${cleanUrl}/api/v1/portal/device-hint`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-myco-device-fp": fp,
      },
      body: JSON.stringify({ deviceFingerprint: fp }),
      signal: timeoutController.signal,
      cache: "no-store",
    });
    if (!response.ok) {
      if (response.status === 401 || response.status === 403 || response.status === 404) {
        unsupportedDeviceHintUntil.set(cleanUrl, Date.now() + UNSUPPORTED_DEVICE_HINT_TTL_MS);
      }
      return "error";
    }
    unsupportedDeviceHintUntil.delete(cleanUrl);
    const data = (await response.json()) as { hasWorkspace?: boolean };
    return data?.hasWorkspace === true ? "active" : "none";
  } catch {
    return "error";
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

/** Queries the dashboard device-hint endpoint using the browser device fingerprint without creating a session. */
export async function fetchDeviceWorkspaceHint(
  targetDashboardUrl: string,
  signal?: AbortSignal
): Promise<boolean> {
  return (await fetchDeviceWorkspaceHintResult(targetDashboardUrl, signal)) === "active";
}

/** Runs the two-layer workspace detection: shared cookie first, then dashboard device-hint fallback. */
export async function resolveWebsiteWorkspace(
  signal?: AbortSignal,
  fallbackWorkspaceActive = false
): Promise<WebsiteWorkspaceState & { hintResult?: DeviceHintResult }> {
  const localCookieActive = hasWorkspaceActiveCookie();
  const publicDashboardUrl = getMycoDashboardUrl();

  let profile: WebsiteProfile | null = null;
  let serverWorkspaceActive = false;
  let serverDashboardUrl = "";

  try {
    const response = await fetch("/api/website-session", { cache: "no-store", signal });
    if (response.ok) {
      const result = (await response.json()) as {
        profile?: WebsiteProfile | null;
        workspaceActive?: boolean;
        dashboardUrl?: string | null;
      };
      profile = result.profile ?? null;
      serverWorkspaceActive = result.workspaceActive === true;
      serverDashboardUrl = normalizeDashboardUrl(result.dashboardUrl);
    }
  } catch {
    // Keep public fallback when session endpoint is unavailable
  }

  const dashboardUrl = publicDashboardUrl || serverDashboardUrl;
  const cookieActive = localCookieActive || hasWorkspaceActiveCookie() || serverWorkspaceActive || profile?.onboarded === true;

  let workspaceActive = cookieActive;
  let hintResult: DeviceHintResult = cookieActive ? "active" : "none";
  if (!cookieActive && dashboardUrl && !signal?.aborted) {
    hintResult = await fetchDeviceWorkspaceHintResult(dashboardUrl, signal);
    if (hintResult === "active") {
      workspaceActive = true;
    } else if (hintResult === "error") {
      workspaceActive = fallbackWorkspaceActive;
    }
  }

  return {
    profile,
    workspaceActive,
    dashboardUrl,
    resolved: hintResult !== "error" || workspaceActive,
    hintResult,
  };
}

export function readCachedWorkspace(): CachedWorkspace | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const raw = window.sessionStorage.getItem(SESSION_CACHE_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as {
      profile?: WebsiteProfile | null;
      workspaceActive?: boolean;
      viaCookie?: boolean;
      dashboardUrl?: string;
      ts?: number;
    };
    if (typeof parsed.ts !== "number" || !("profile" in parsed)) return undefined;
    return {
      profile: parsed.profile ?? null,
      workspaceActive: parsed.workspaceActive === true,
      viaCookie: parsed.viaCookie === true,
      dashboardUrl: normalizeDashboardUrl(parsed.dashboardUrl),
      fresh: Date.now() - parsed.ts < SESSION_CACHE_TTL_MS,
    };
  } catch {
    return undefined;
  }
}

export function shouldInvalidateCookieWorkspaceCache(
  cached: CachedWorkspace | undefined,
  cookieActiveNow: boolean
): boolean {
  return Boolean(cached && cached.viaCookie && !cookieActiveNow && cached.profile?.onboarded !== true);
}

export function writeCachedWorkspace(state: {
  profile: WebsiteProfile | null;
  workspaceActive: boolean;
  viaCookie?: boolean;
  dashboardUrl: string;
}) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      SESSION_CACHE_KEY,
      JSON.stringify({ ...state, ts: Date.now() })
    );
  } catch {}
}

export function clearWebsiteSessionCache({ notify = true }: { notify?: boolean } = {}) {
  negativeDeviceHintUntil = 0;
  unsupportedDeviceHintUntil.clear();
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(SESSION_CACHE_KEY);
  } catch {}
  if (notify) {
    window.dispatchEvent(new CustomEvent(SESSION_EVENT, { detail: { refresh: true } }));
  }
}

export function setWebsiteSessionProfile(profile: WebsiteProfile | null) {
  negativeDeviceHintUntil = 0;
  const workspaceActive = hasWorkspaceActiveCookie() || profile?.onboarded === true;
  writeCachedWorkspace({
    profile,
    workspaceActive,
    dashboardUrl: getMycoDashboardUrl(),
  });
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(SESSION_EVENT, { detail: { profile, workspaceActive } }));
  }
}

function isAuthRoute(pathname: string | null) {
  return pathname === "/login" || pathname === "/signup" || pathname === "/account" || pathname?.startsWith("/auth/");
}

export function WebsiteSessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<WebsiteWorkspaceState>(defaultWorkspaceState);
  const stateRef = useRef<WebsiteWorkspaceState>(state);
  stateRef.current = state;
  const pathname = usePathname();
  const prevPathRef = useRef<string | null>(pathname);
  const lastFetchedRef = useRef<number>(0);
  const viaCookieRef = useRef<boolean>(false);
  const inFlightRefreshRef = useRef<Promise<void> | null>(null);
  const mountControllerRef = useRef<AbortController | null>(null);

  const runRefresh = (force = false) => {
    const now = Date.now();
    const cooldown =
      stateRef.current.profile && !stateRef.current.profile.onboarded
        ? UNONBOARDED_FOCUS_COOLDOWN_MS
        : FOCUS_REFRESH_COOLDOWN_MS;
    if (!force && lastFetchedRef.current && now - lastFetchedRef.current < cooldown) {
      if (hasWorkspaceActiveCookie() && !stateRef.current.workspaceActive) {
        setState((prev) => ({ ...prev, workspaceActive: true }));
      }
      return;
    }
    if (inFlightRefreshRef.current) return;
    lastFetchedRef.current = now;

    const controller = mountControllerRef.current;
    const signal = controller?.signal;
    const skipNegativeDeviceHint = !force && negativeDeviceHintUntil > now;

    const task = (async () => {
      try {
        const nextState = skipNegativeDeviceHint
          ? await (async () => {
              const localCookieActive = hasWorkspaceActiveCookie();
              const publicDashboardUrl = getMycoDashboardUrl();
              let profile: WebsiteProfile | null = null;
              let serverWorkspaceActive = false;
              let serverDashboardUrl = "";
              try {
                const res = await fetch("/api/website-session", { cache: "no-store", signal });
                if (res.ok) {
                  const result = (await res.json()) as {
                    profile?: WebsiteProfile | null;
                    workspaceActive?: boolean;
                    dashboardUrl?: string | null;
                  };
                  profile = result.profile ?? null;
                  serverWorkspaceActive = result.workspaceActive === true;
                  serverDashboardUrl = normalizeDashboardUrl(result.dashboardUrl);
                }
              } catch {}
              const dashboardUrl = publicDashboardUrl || serverDashboardUrl;
              const workspaceActive =
                localCookieActive ||
                hasWorkspaceActiveCookie() ||
                serverWorkspaceActive ||
                profile?.onboarded === true;
              const hintResult: DeviceHintResult = workspaceActive ? "active" : "none";
              return { profile, workspaceActive, dashboardUrl, resolved: true, hintResult };
            })()
          : await resolveWebsiteWorkspace(signal, stateRef.current.workspaceActive);

        if (!skipNegativeDeviceHint && nextState.hintResult !== "error") {
          negativeDeviceHintUntil = nextState.workspaceActive ? 0 : Date.now() + NEGATIVE_DEVICE_HINT_TTL_MS;
        }
        if (signal?.aborted) return;
        const currentCookieActive = hasWorkspaceActiveCookie();
        viaCookieRef.current = currentCookieActive;
        if (nextState.hintResult !== "error" || currentCookieActive) {
          writeCachedWorkspace({
            profile: nextState.profile ?? null,
            workspaceActive: nextState.workspaceActive,
            viaCookie: currentCookieActive,
            dashboardUrl: nextState.dashboardUrl,
          });
        }
        const { hintResult: _dropHint, ...cleanState } = nextState;
        setState(cleanState);
      } catch {
        if (!signal?.aborted) {
          setState((prev) => ({
            ...prev,
            profile: prev.profile ?? null,
            resolved: true,
          }));
        }
      } finally {
        inFlightRefreshRef.current = null;
      }
    })();

    inFlightRefreshRef.current = task;
  };

  // Sync the analytics identity with the signed-in user. A cached profile from
  // before ids were exposed has no id, so it is neither an identify nor a sign-out.
  const profileId = state.profile?.id;
  const profileName = state.profile?.name;
  const signedOut = state.profile === null;
  useEffect(() => {
    if (profileId) setMarketingAnalyticsUser({ id: profileId, name: profileName || undefined });
    else if (signedOut) setMarketingAnalyticsUser(null);
  }, [profileId, profileName, signedOut]);

  useEffect(() => {
    const controller = new AbortController();
    mountControllerRef.current = controller;

    const isExplicitSignout =
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("signed_out") === "1";

    if (isExplicitSignout) {
      negativeDeviceHintUntil = 0;
      try {
        window.sessionStorage.removeItem(SESSION_CACHE_KEY);
      } catch {}
      setState({
        profile: null,
        workspaceActive: false,
        dashboardUrl: getMycoDashboardUrl(),
        resolved: false,
      });
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.delete("signed_out");
      const cleaned = `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}` || "/";
      window.history.replaceState(window.history.state, "", cleaned);
    }

    const cookieActiveNow = !isExplicitSignout && hasWorkspaceActiveCookie();
    const cached = isExplicitSignout ? undefined : readCachedWorkspace();
    const cookieDisappeared = shouldInvalidateCookieWorkspaceCache(cached, cookieActiveNow);
    viaCookieRef.current = cookieActiveNow || Boolean(cached && !cookieDisappeared && cached.viaCookie);

    if (cached && !cookieDisappeared) {
      setState({
        profile: cached.profile,
        workspaceActive: cookieActiveNow || cached.workspaceActive || cached.profile?.onboarded === true,
        dashboardUrl: getMycoDashboardUrl() || cached.dashboardUrl,
        resolved: cached.fresh,
      });
    } else if (cookieActiveNow) {
      setState((prev) => ({ ...prev, workspaceActive: true }));
    } else if (cookieDisappeared) {
      try {
        window.sessionStorage.removeItem(SESSION_CACHE_KEY);
      } catch {}
      setState({
        profile: cached?.profile ?? null,
        workspaceActive: false,
        dashboardUrl: getMycoDashboardUrl() || cached?.dashboardUrl || "",
        resolved: false,
      });
    }

    if (!cached?.fresh || cookieDisappeared) {
      runRefresh(cookieDisappeared || !cached);
    }

    const onFocus = () => {
      if (hasWorkspaceActiveCookie()) {
        viaCookieRef.current = true;
        setState((prev) => ({ ...prev, workspaceActive: true }));
      } else if (viaCookieRef.current && stateRef.current.workspaceActive && stateRef.current.profile?.onboarded !== true) {
        // Only invalidate immediately when a cookie-backed session lost its shared myco_workspace_active cookie
        viaCookieRef.current = false;
        try {
          window.sessionStorage.removeItem(SESSION_CACHE_KEY);
        } catch {}
        setState((prev) => ({ ...prev, workspaceActive: false }));
        negativeDeviceHintUntil = 0;
        runRefresh(true);
        return;
      }
      runRefresh(false);
    };
    const onSessionEvent = (event: Event) => {
      const detail = (
        event as CustomEvent<{ profile?: WebsiteProfile | null; workspaceActive?: boolean; refresh?: boolean }>
      ).detail;
      if (detail && "profile" in detail) {
        lastFetchedRef.current = Date.now();
        setState((prev) => ({
          ...prev,
          profile: detail.profile ?? null,
          workspaceActive:
            detail.workspaceActive ?? (hasWorkspaceActiveCookie() || detail.profile?.onboarded === true),
        }));
      } else {
        negativeDeviceHintUntil = 0;
        runRefresh(true);
      }
    };

    window.addEventListener("focus", onFocus);
    window.addEventListener(SESSION_EVENT, onSessionEvent);
    return () => {
      controller.abort();
      mountControllerRef.current = null;
      window.removeEventListener("focus", onFocus);
      window.removeEventListener(SESSION_EVENT, onSessionEvent);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const comingFromAuth = isAuthRoute(prevPathRef.current) && prevPathRef.current !== pathname;
    prevPathRef.current = pathname;
    if (comingFromAuth) {
      negativeDeviceHintUntil = 0;
      runRefresh(true);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  return (
    <WebsiteWorkspaceContext.Provider value={state}>
      {children}
    </WebsiteWorkspaceContext.Provider>
  );
}

export function useWebsiteWorkspace() {
  return useContext(WebsiteWorkspaceContext);
}

export function useWebsiteSession() {
  return useContext(WebsiteWorkspaceContext).profile;
}
