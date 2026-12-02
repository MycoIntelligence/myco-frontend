import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const EXTRA_AUTH_COOKIE_NAMES = ["myco_login_otp", "myco_email_otp", "myco_reset_otp"];

function resolveAllowedDashboardOrigins(): Set<string> {
  const allowed = new Set<string>();
  const configured = [
    process.env.MYCO_DASHBOARD_URL,
    process.env.NEXT_PUBLIC_MYCO_DASHBOARD_URL,
  ];
  for (const raw of configured) {
    if (!raw) continue;
    try {
      allowed.add(new URL(raw.trim()).origin);
    } catch {
      // Ignore malformed env values
    }
  }
  if (process.env.NODE_ENV !== "production" && process.env.VERCEL_ENV !== "production") {
    allowed.add("http://localhost:3456");
    allowed.add("http://127.0.0.1:3456");
    allowed.add("http://localhost:3000");
    allowed.add("http://127.0.0.1:3000");
  }
  return allowed;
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
  await clearWebsiteSessionCookies();
  const nextParam = new URL(request.url).searchParams.get("next");
  const destination = nextParam === "login" ? "/login?intent=trial" : "/?signed_out=1";
  const targetUrl = new URL(destination, request.url);
  const response = NextResponse.redirect(targetUrl, 307);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
