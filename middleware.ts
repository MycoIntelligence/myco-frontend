import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getDashboardEntryUrl, getDashboardRegisterUrl, getMycoDashboardUrl } from "@/lib/account-paths";
import { authCookieOptions, getSupabaseConfig } from "@/lib/supabase/config";

export async function middleware(request: NextRequest) {
  const dashboardUrl = getMycoDashboardUrl();
  if (dashboardUrl) {
    const pathname = request.nextUrl.pathname.replace(/\/+$/, "");
    const target = pathname === "/signup"
      ? getDashboardRegisterUrl(dashboardUrl)
      : getDashboardEntryUrl(dashboardUrl);
    const response = NextResponse.redirect(target, 307);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }

  const hasAuthCookie = request.cookies.getAll().some((cookie) => cookie.name.startsWith("sb-"));
  if (!hasAuthCookie) {
    const response = request.nextUrl.pathname === "/account"
      ? NextResponse.redirect(new URL("/login", request.url))
      : NextResponse.next({ request });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }

  const config = getSupabaseConfig();
  if (!config) return NextResponse.next();

  let response = NextResponse.next({ request });
  const supabase = createServerClient(config.url, config.key, {
    cookieOptions: authCookieOptions,
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  await supabase.auth.getClaims();
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = { matcher: ["/account", "/login", "/signup"] };
