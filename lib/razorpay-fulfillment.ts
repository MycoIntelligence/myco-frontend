import { escapeSqlLikePattern } from "@/lib/email-policy";
import { sendWebsitePaidUpgradeEmail } from "@/lib/customer-lifecycle-email";
import { createWebsiteSignupAdmin } from "@/lib/supabase/server";
import { verifyLegacySyntheticEmail } from "@/lib/website-contact-email";

type FulfillmentAdmin = NonNullable<ReturnType<typeof createWebsiteSignupAdmin>>;

interface ResolvedCustomerWorkspace {
  resolvedEmail: string;
  customer: {
    id: string;
    organization_id: string;
    name?: string | null;
    purchased_seats?: number | null;
  };
}

/** Resolves the verified contact email for a Supabase Auth user, recovering legacy synthetic accounts if needed. */
async function resolveVerifiedContactEmail(
  admin: FulfillmentAdmin,
  params: {
    userId: string;
    contactEmail?: string | null;
    appMetadata?: Record<string, unknown>;
    userMetadata?: Record<string, unknown>;
  }
): Promise<string> {
  const rawUserEmail = typeof params.contactEmail === "string" ? params.contactEmail.trim().toLowerCase() : "";
  const rawAppMetaEmail =
    typeof params.appMetadata?.myco_contact_email === "string"
      ? params.appMetadata.myco_contact_email.trim().toLowerCase()
      : "";
  let resolvedEmail =
    rawUserEmail && !rawUserEmail.endsWith("@myco-website.invalid")
      ? rawUserEmail
      : params.appMetadata?.myco_website_password_account === true && rawAppMetaEmail
      ? rawAppMetaEmail
      : "";

  if (!resolvedEmail && rawUserEmail.endsWith("@myco-website.invalid")) {
    try {
      const { data: wcd } = await (admin as any)
        .from("website_customer_data")
        .select("email")
        .eq("user_id", params.userId)
        .limit(1)
        .maybeSingle();
      const dbEmail = typeof wcd?.email === "string" ? wcd.email.trim().toLowerCase() : "";
      if (dbEmail && !dbEmail.endsWith("@myco-website.invalid")) {
        resolvedEmail = dbEmail;
      }
    } catch {}
    if (!resolvedEmail) {
      resolvedEmail = verifyLegacySyntheticEmail({
        email: params.contactEmail,
        user_metadata: params.userMetadata,
      });
    }
  }

  return resolvedEmail;
}

/** Finds an active dashboard customer workspace row required for paid checkout activation. */
export async function findCustomerWorkspaceForPayment(params: {
  userId: string;
  contactEmail?: string | null;
  appMetadata?: Record<string, unknown>;
  userMetadata?: Record<string, unknown>;
}): Promise<
  | { ok: true; admin: FulfillmentAdmin; workspace: ResolvedCustomerWorkspace }
  | { ok: false; code: "UNAVAILABLE" | "WORKSPACE_NOT_FOUND" | "LOOKUP_ERROR"; error: string }
> {
  const admin = createWebsiteSignupAdmin();
  if (!admin) {
    return { ok: false, code: "UNAVAILABLE", error: "Billing persistence service is unavailable." };
  }

  const resolvedEmail = await resolveVerifiedContactEmail(admin, params);
  if (!resolvedEmail) {
    return {
      ok: false,
      code: "WORKSPACE_NOT_FOUND",
      error: "Complete your workspace setup before upgrading to a paid plan.",
    };
  }

  const { data: customer, error: custLookupErr } = await (admin as any)
    .from("customers")
    .select("id, organization_id, name, purchased_seats")
    .ilike("contact_email", escapeSqlLikePattern(resolvedEmail))
    .neq("status", "revoked")
    .limit(1)
    .maybeSingle();

  if (custLookupErr) {
    return {
      ok: false,
      code: "LOOKUP_ERROR",
      error: custLookupErr.message || "Failed to look up dashboard workspace.",
    };
  }

  if (!customer?.id || !customer?.organization_id) {
    return {
      ok: false,
      code: "WORKSPACE_NOT_FOUND",
      error: "No active dashboard workspace was found for this account. Complete workspace onboarding first.",
    };
  }

  return {
    ok: true,
    admin,
    workspace: {
      resolvedEmail,
      customer: {
        id: customer.id,
        organization_id: customer.organization_id,
        name: customer.name || null,
        purchased_seats: customer.purchased_seats,
      },
    },
  };
}

function classifyCustomerUpdateError(err: unknown): {
  statusCheck: boolean;
  missingPaidCols: boolean;
  message: string;
} {
  const e = (err || {}) as { code?: unknown; message?: unknown };
  const code = typeof e.code === "string" ? e.code : "";
  const message = typeof e.message === "string" ? e.message : "";
  return {
    statusCheck: code === "23514" || /customers_status_check/i.test(message),
    missingPaidCols: code === "PGRST204" || code === "42703" || /paid_/i.test(message),
    message,
  };
}

/** Updates `customers` for paid activation while falling back cleanly on strict status checks or missing `paid_*` columns. */
async function updateCustomerPaidState(
  admin: FulfillmentAdmin,
  customerId: string,
  period: "monthly" | "annual",
  startedAt: string,
  expiresAt: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const base = { billing_status: "active", updated_at: startedAt };
  const paidCols = { paid_plan_type: period, paid_started_at: startedAt, paid_expires_at: expiresAt };
  const runUpdate = (payload: Record<string, unknown>) =>
    (admin as any).from("customers").update(payload).eq("id", customerId);

  const first = await runUpdate({ status: "active_paid", ...base, ...paidCols });
  if (!first.error) return { ok: true };

  const c1 = classifyCustomerUpdateError(first.error);
  if (!c1.statusCheck && !c1.missingPaidCols) {
    return { ok: false, error: c1.message || "Failed to activate dashboard workspace." };
  }

  const second = await runUpdate({
    status: c1.statusCheck ? "approved" : "active_paid",
    ...base,
    ...(c1.missingPaidCols ? {} : paidCols),
  });
  if (!second.error) return { ok: true };

  const c2 = classifyCustomerUpdateError(second.error);
  if ((c1.statusCheck && c1.missingPaidCols) || (!c2.statusCheck && !c2.missingPaidCols)) {
    return { ok: false, error: c2.message || "Failed to activate dashboard workspace." };
  }

  const finalRes = await runUpdate({ status: "approved", ...base });
  return finalRes.error
    ? { ok: false, error: finalRes.error.message || "Failed to activate dashboard workspace." }
    : { ok: true };
}

export async function recordVerifiedRazorpayPayment(params: {
  userId: string;
  contactEmail?: string | null;
  appMetadata?: Record<string, unknown>;
  userMetadata?: Record<string, unknown>;
  orderId: string;
  paymentId: string;
  period: "monthly" | "annual";
  amountPaise?: number;
  currency?: string;
}): Promise<{ ok: true; alreadyProcessed?: boolean } | { ok: false; error: string }> {
  const admin = createWebsiteSignupAdmin();
  if (!admin) {
    return { ok: false, error: "Billing persistence service is unavailable." };
  }

  let effectiveUserMetadata = params.userMetadata || {};
  if (typeof (admin.auth.admin as any).getUserById === "function") {
    try {
      const { data: liveUserRes } = await (admin.auth.admin as any).getUserById(params.userId);
      if (liveUserRes?.user?.user_metadata && typeof liveUserRes.user.user_metadata === "object") {
        effectiveUserMetadata = liveUserRes.user.user_metadata;
      }
    } catch {}
  }

  const processedIds = Array.isArray(effectiveUserMetadata.processed_razorpay_payment_ids)
    ? (effectiveUserMetadata.processed_razorpay_payment_ids as unknown[]).filter(
        (id): id is string => typeof id === "string"
      )
    : [];
  const isReplay =
    effectiveUserMetadata.last_razorpay_payment_id === params.paymentId ||
    (Boolean(params.orderId) && effectiveUserMetadata.last_razorpay_order_id === params.orderId) ||
    processedIds.includes(params.paymentId);
  if (isReplay) {
    return { ok: true, alreadyProcessed: true };
  }

  // 1. Resolve & activate dashboard customer workspace and billing subscription strictly before recording replay proof.
  const workspaceRes = await findCustomerWorkspaceForPayment({
    userId: params.userId,
    contactEmail: params.contactEmail,
    appMetadata: params.appMetadata,
    userMetadata: effectiveUserMetadata,
  });
  if (!workspaceRes.ok) {
    return { ok: false, error: workspaceRes.error };
  }

  const { resolvedEmail, customer } = workspaceRes.workspace;
  const now = new Date();
  const startedAt = now.toISOString();
  const durationDays = params.period === "annual" ? 365 : 30;
  const expiresAt = new Date(now.getTime() + durationDays * 24 * 3600 * 1000).toISOString();
  const planLabel = params.period === "annual" ? "Annual Plan (365 Days)" : "Monthly Plan (30 Days)";

  const custResult = await updateCustomerPaidState(admin, customer.id, params.period, startedAt, expiresAt);
  if (!custResult.ok) {
    return custResult;
  }

  const { error: subUpsertErr } = await (admin as any)
    .from("billing_subscriptions")
    .upsert(
      {
        organization_id: customer.organization_id,
        plan_name: planLabel,
        status: "active",
        seat_count: Number(customer.purchased_seats) || 1,
        token_allowance_monthly: 100000000,
        renewal_date: expiresAt,
        billing_email: resolvedEmail,
        provider_status: "adapter_ready",
      },
      { onConflict: "organization_id" }
    );

  if (subUpsertErr) {
    return { ok: false, error: subUpsertErr.message || "Failed to record billing subscription." };
  }

  // 2. Persist verified payment proof in Supabase Auth user_metadata only after activation succeeds.
  const nextProcessedIds = [...processedIds.filter((id) => id !== params.paymentId), params.paymentId].slice(-50);
  const { error: metaErr } = await admin.auth.admin.updateUserById(params.userId, {
    user_metadata: {
      ...effectiveUserMetadata,
      paid_plan_type: params.period,
      paid_started_at: startedAt,
      paid_expires_at: expiresAt,
      paid_verified_at: startedAt,
      last_razorpay_order_id: params.orderId,
      last_razorpay_payment_id: params.paymentId,
      processed_razorpay_payment_ids: nextProcessedIds,
      ...(typeof params.amountPaise === "number" ? { last_razorpay_amount_paise: params.amountPaise } : {}),
      ...(params.currency ? { last_razorpay_currency: params.currency } : {}),
    },
  });

  if (metaErr) {
    return { ok: false, error: metaErr.message || "Failed to persist payment metadata." };
  }

  await sendWebsitePaidUpgradeEmail({
    recipientEmail: resolvedEmail,
    workspaceName: customer.name || resolvedEmail,
    period: params.period,
    seats: Number(customer.purchased_seats) || 1,
    startedAt,
    expiresAt,
  }).catch(() => undefined);

  return { ok: true };
}
