import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const EXTRA_AUTH_COOKIE_NAMES = ["myco_login_otp", "myco_email_otp", "myco_reset_otp"];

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
  const origin = request.headers.get("origin")?.trim();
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
  for (const cookie of cookieStore.getAll()) {
    if (cookie.name.startsWith("sb-") || EXTRA_AUTH_COOKIE_NAMES.includes(cookie.name)) {
      cookieStore.delete(cookie.name);
    }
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
  return NextResponse.json(
    { ok: true },
    {
      headers: {
        "Cache-Control": "no-store",
        ...buildCorsHeaders(request),
      },
    }
  );
}

export async function GET(request: Request) {
  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  const secFetchDest = request.headers.get("sec-fetch-dest")?.trim().toLowerCase();
  if (secFetchSite === "cross-site" && secFetchDest && secFetchDest !== "document") {
    return NextResponse.json(
      { ok: false, error: "Forbidden cross-site signout subresource request." },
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
  return response;
}
