import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { deleteWebsiteSessionCookiesFromStore } from "@/lib/website-auth-cookies";

function parseOrigin(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

function resolveAllowedDashboardOrigins(): Set<string> {
  const allowed = new Set<string>();
  const configured = [
    process.env.MYCO_DASHBOARD_URL,
    process.env.NEXT_PUBLIC_MYCO_DASHBOARD_URL,
    process.env.CONTROL_PLANE_URL,
    process.env.MYCO_CONTROL_PLANE_URL,
  ];
  for (const raw of configured) {
    const origin = parseOrigin(raw);
    if (origin) allowed.add(origin);
  }
  if (process.env.NODE_ENV !== "production" && process.env.VERCEL_ENV !== "production") {
    allowed.add("http://localhost:3456");
    allowed.add("http://127.0.0.1:3456");
    allowed.add("http://localhost:3000");
    allowed.add("http://127.0.0.1:3000");
  }
  return allowed;
}

function resolveAllowedSignoutOrigins(request: Request): Set<string> {
  const allowed = resolveAllowedDashboardOrigins();
  const selfCandidates = [
    request.url,
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.SITE_URL,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL.replace(/^https?:\/\//i, "")}` : undefined,
  ];
  for (const candidate of selfCandidates) {
    const origin = parseOrigin(candidate);
    if (origin) allowed.add(origin);
  }
  return allowed;
}

function isAllowedSignoutPostOrigin(request: Request): boolean {
  const allowed = resolveAllowedSignoutOrigins(request);
  const originHeader = request.headers.get("origin");
  const parsedOrigin = parseOrigin(originHeader);
  if (originHeader !== null) {
    return Boolean(parsedOrigin && allowed.has(parsedOrigin));
  }

  const refererHeader = request.headers.get("referer");
  if (refererHeader !== null) {
    const parsedReferer = parseOrigin(refererHeader);
    return Boolean(parsedReferer && allowed.has(parsedReferer));
  }

  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite === "cross-site") {
    return false;
  }

  return true;
}

function buildCorsHeaders(request: Request): Record<string, string> {
  const origin = parseOrigin(request.headers.get("origin"));
  if (!origin) return {};
  if (!resolveAllowedDashboardOrigins().has(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    Vary: "Origin",
  };
}

async function clearWebsiteSessionCookies() {
  const supabase = await createSupabaseServerClient();
  if (supabase) {
    await Promise.race([
      supabase.auth.signOut({ scope: "local" }).catch(() => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, 350)),
    ]);
  }
  const cookieStore = await cookies();
  deleteWebsiteSessionCookiesFromStore(cookieStore);
}

/**
 * Emits explicit Set-Cookie expiration headers for `myco_workspace_active`
 * (including the shared `.mycointelligence.com` parent domain when applicable).
 */
function appendWorkspaceCookieClearHeaders(request: Request, response: NextResponse) {
  response.headers.append("Set-Cookie", "myco_workspace_active=; Path=/; Max-Age=0; SameSite=Lax");
  try {
    const hostname = new URL(request.url).hostname.toLowerCase();
    if (hostname === "mycointelligence.com" || hostname.endsWith(".mycointelligence.com")) {
      response.headers.append(
        "Set-Cookie",
        "myco_workspace_active=; Path=/; Domain=.mycointelligence.com; Max-Age=0; SameSite=Lax; Secure"
      );
    }
  } catch {
    // Ignore malformed request URL
  }
}

export async function OPTIONS(request: Request) {
  return new NextResponse(null, {
    status: 204,
    headers: {
      "Cache-Control": "no-store",
      ...buildCorsHeaders(request),
    },
  });
}

export async function POST(request: Request) {
  if (!isAllowedSignoutPostOrigin(request)) {
    return NextResponse.json(
      { ok: false, error: "Forbidden cross-origin signout request." },
      {
        status: 403,
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  }
  await clearWebsiteSessionCookies();
  const response = NextResponse.json(
    { ok: true },
    {
      headers: {
        "Cache-Control": "no-store",
        ...buildCorsHeaders(request),
      },
    }
  );
  appendWorkspaceCookieClearHeaders(request, response);
  return response;
}

export async function GET(request: Request) {
  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  const secFetchDest = request.headers.get("sec-fetch-dest")?.trim().toLowerCase();
  const refererHeader = request.headers.get("referer");
  const allowed = resolveAllowedSignoutOrigins(request);
  const parsedReferer = refererHeader !== null ? parseOrigin(refererHeader) : null;

  const isDisallowedReferer = refererHeader !== null && (!parsedReferer || !allowed.has(parsedReferer));
  const isCrossSiteSubresource = secFetchSite === "cross-site" && secFetchDest && secFetchDest !== "document";
  const isUntrustedCrossSiteNav =
    secFetchSite === "cross-site" && (!parsedReferer || !allowed.has(parsedReferer));

  if (isDisallowedReferer || isCrossSiteSubresource || isUntrustedCrossSiteNav) {
    return NextResponse.json(
      { ok: false, error: "Forbidden cross-site signout request." },
      {
        status: 403,
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  }
  await clearWebsiteSessionCookies();
  const nextParam = new URL(request.url).searchParams.get("next");
  const destination = nextParam === "login" ? "/login?intent=trial" : "/?signed_out=1";
  const targetUrl = new URL(destination, request.url);
  const response = NextResponse.redirect(targetUrl, 307);
  response.headers.set("Cache-Control", "no-store");
  appendWorkspaceCookieClearHeaders(request, response);
  return response;
}
