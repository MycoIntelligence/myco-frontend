import { createServerClient } from "@supabase/ssr";
import { createAdminClient, createContextClient } from "@supabase/server/core";
import { cookies } from "next/headers";
import { authCookieOptions, getSupabaseConfig } from "./config";

type WebsiteCustomerRow = {
  user_id: string;
  full_name: string | null;
  email: string;
  created_at: string;
  trial_requested_at: string | null;
};

type DashboardCustomerRow = {
  id: string;
  contact_email: string;
  status: string;
};

type WebsiteCustomerDatabase = {
  public: {
    Tables: {
      website_customer_data: {
        Row: WebsiteCustomerRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      customers: {
        Row: DashboardCustomerRow;
        Insert: never;
        Update: never;
        Relationships: [];
      };
    };
    Views: Record<never, never>;
    Functions: {
      request_website_customer_trial: { Args: Record<never, never>; Returns: undefined };
      website_direct_signup_status: { Args: { contact_email: string }; Returns: "ready" | "exists" };
      register_website_email_otp_challenge: {
        Args: {
          challenge_id: string;
          contact_email: string;
          canonical_contact_email: string;
          expires_at_ts: string;
        };
        Returns: undefined;
      };
      consume_website_email_otp_attempt: {
        Args: {
          challenge_id: string;
          is_match: boolean;
          max_attempts?: number;
        };
        Returns: "verified" | "invalid" | "locked" | "consumed" | "expired" | "missing";
      };
      website_device_signup_status: {
        Args: {
          device_fp_hash: string;
          account_canonical_email: string;
          max_accounts?: number;
        };
        Returns: "allowed" | "blocked";
      };
      register_website_device_signup: {
        Args: {
          device_fp_hash: string;
          account_canonical_email: string;
          account_email: string;
          max_accounts?: number;
        };
        Returns: "allowed" | "blocked" | "invalid";
      };
      claim_website_razorpay_payment: {
        Args: {
          p_payment_id: string;
          p_order_id: string;
          p_user_id: string;
          p_organization_id: string;
          p_period: string;
          p_amount_paise?: number | null;
          p_currency?: string | null;
        };
        Returns: string;
      };
      release_website_razorpay_payment: {
        Args: {
          p_payment_id: string;
        };
        Returns: undefined;
      };
    };
  };
};

export function hasSupabaseAuthCookie(cookieStore: Pick<Awaited<ReturnType<typeof cookies>>, "getAll">) {
  return cookieStore.getAll().some((cookie) => cookie.name.startsWith("sb-"));
}

export async function createSupabaseServerClient({ readOnly = false } = {}) {
  const config = getSupabaseConfig();
  if (!config) return null;

  const cookieStore = await cookies();
  return createServerClient(config.url, config.key, {
    cookieOptions: authCookieOptions,
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(cookiesToSet) {
        // Middleware updates session cookies before Server Components render.
        if (readOnly) return;
        for (const { name, value, options } of cookiesToSet) {
          cookieStore.set(name, value, options);
        }
      },
    },
  });
}

/** Creates a cookie-free Supabase client for credential verification without persisting session cookies. */
export function createSupabaseStatelessClient() {
  const config = getSupabaseConfig();
  if (!config) return null;

  return createServerClient(config.url, config.key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    cookies: {
      getAll: () => [],
      setAll: () => {},
    },
  });
}

export function createWebsiteSignupAdmin() {
  const config = getSupabaseConfig();
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!config || !secretKey) return null;

  return createAdminClient<WebsiteCustomerDatabase>({
    env: { url: config.url, secretKeys: { default: secretKey } },
  });
}

export async function getWebsiteCustomerSession({ readOnly = false } = {}): Promise<{
  user: {
    id: string;
    email?: string | null;
    user_metadata?: Record<string, unknown>;
    app_metadata?: Record<string, unknown>;
  };
  supabase: ReturnType<typeof createContextClient<WebsiteCustomerDatabase>>;
  accessToken: string;
  refreshSession?: () => ReturnType<ReturnType<typeof createServerClient>["auth"]["refreshSession"]>;
} | null> {
  const config = getSupabaseConfig();
  if (!config) return null;

  const cookieStore = await cookies();
  if (!hasSupabaseAuthCookie(cookieStore)) return null;

  const authClient = createServerClient(config.url, config.key, {
    cookieOptions: authCookieOptions,
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(cookiesToSet) {
        if (readOnly) return;
        for (const { name, value, options } of cookiesToSet) {
          cookieStore.set(name, value, options);
        }
      },
    },
  });

  const { data: { session } } = await authClient.auth.getSession();
  const token = session?.access_token;
  if (!token) return null;

  let user = null;
  const { data: claimsData, error: claimsError } = await authClient.auth.getClaims(token);
  const claims = claimsData?.claims as {
    sub?: string;
    email?: string;
    user_metadata?: Record<string, unknown>;
    app_metadata?: Record<string, unknown>;
  } | undefined;

  if (!claimsError && claims?.sub) {
    user = {
      id: claims.sub,
      email: typeof claims.email === "string" ? claims.email : session.user?.email,
      user_metadata: claims.user_metadata ?? session.user?.user_metadata ?? {},
      app_metadata: claims.app_metadata ?? session.user?.app_metadata ?? {},
    };
  } else {
    const { data: userData, error } = await authClient.auth.getUser(token);
    if (error || !userData.user) return null;
    user = userData.user;
  }

  const supabase = createContextClient<WebsiteCustomerDatabase>({
    auth: { token },
    env: { url: config.url, publishableKeys: { default: config.key } },
  });
  return {
    user,
    supabase,
    accessToken: token,
    refreshSession: () => authClient.auth.refreshSession(),
  };
}
