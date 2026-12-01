import { escapeSqlLikePattern } from "@/lib/email-policy";
import { createWebsiteSignupAdmin } from "@/lib/supabase/server";
import { verifyLegacySyntheticEmail } from "@/lib/website-contact-email";

function isMissingRelationError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return err.code === "42P01" || err.code === "PGRST205" || /relation .* does not exist/i.test(err.message || "");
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

  const nextProcessedIds = [...processedIds.filter((id) => id !== params.paymentId), params.paymentId].slice(-50);

  const now = new Date();
  const startedAt = now.toISOString();
  const durationDays = params.period === "annual" ? 365 : 30;
  const expiresAt = new Date(now.getTime() + durationDays * 24 * 3600 * 1000).toISOString();
  const planLabel = params.period === "annual" ? "Annual Plan (365 Days)" : "Monthly Plan (30 Days)";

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
        user_metadata: effectiveUserMetadata,
      });
    }
  }

  // 1. Activate dashboard customer workspace & billing subscription FIRST so retries never skip activation on transient DB failures.
  if (resolvedEmail) {
    const { data: customer, error: custLookupErr } = await (admin as any)
      .from("customers")
      .select("id, organization_id, purchased_seats")
      .ilike("contact_email", escapeSqlLikePattern(resolvedEmail))
      .neq("status", "revoked")
      .limit(1)
      .maybeSingle();

    if (custLookupErr) {
      if (!isMissingRelationError(custLookupErr)) {
        return { ok: false, error: custLookupErr.message || "Failed to look up dashboard workspace." };
      }
    } else if (customer?.id) {
      const { error: custUpdateErr } = await (admin as any)
        .from("customers")
        .update({
          status: "active_paid",
          billing_status: "active",
          paid_plan_type: params.period,
          paid_started_at: startedAt,
          paid_expires_at: expiresAt,
          updated_at: startedAt,
        })
        .eq("id", customer.id);

      if (custUpdateErr && !isMissingRelationError(custUpdateErr)) {
        return { ok: false, error: custUpdateErr.message || "Failed to activate dashboard workspace." };
      }

      if (customer.organization_id) {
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
              provider_status: `razorpay:${params.paymentId}`,
            },
            { onConflict: "organization_id" }
          );

        if (subUpsertErr && !isMissingRelationError(subUpsertErr)) {
          return { ok: false, error: subUpsertErr.message || "Failed to record billing subscription." };
        }
      }
    }
  }

  // 2. Persist verified payment proof in Supabase Auth user_metadata only after activation succeeds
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

  return { ok: true };
}
