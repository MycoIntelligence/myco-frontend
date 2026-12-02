import { createHash } from "node:crypto";
import { canonicalizeEmail } from "@/lib/email-policy";

export const DEVICE_TRIAL_BLOCK_MESSAGE =
  "A free trial account has already been created on this device. Please sign in to your existing workspace or contact support for team access.";

const DEVICE_FP_PATTERN = /^[a-z0-9_-]{16,128}$/;
const globalDeviceStore = globalThis as unknown as {
  __mycoDeviceMemoryStore?: Map<string, Set<string>>;
};
const deviceMemoryStore =
  globalDeviceStore.__mycoDeviceMemoryStore ??
  (globalDeviceStore.__mycoDeviceMemoryStore = new Map<string, Set<string>>());

export function getMaxWebsiteTrialSignupsPerDevice(): number {
  const raw = process.env.MAX_WEBSITE_TRIAL_SIGNUPS_PER_DEVICE;
  if (raw === undefined || raw.trim() === "") {
    return 1;
  }
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return 1;
  }
  return parsed;
}

export function normalizeWebsiteDeviceFingerprint(rawFingerprint: unknown): string {
  if (typeof rawFingerprint !== "string") {
    return "";
  }
  const cleaned = rawFingerprint.trim().toLowerCase();
  if (!DEVICE_FP_PATTERN.test(cleaned)) {
    return "";
  }
  return cleaned;
}

export function hashWebsiteDeviceFingerprint(rawFingerprint: unknown): string {
  const normalized = normalizeWebsiteDeviceFingerprint(rawFingerprint);
  if (!normalized) {
    return "";
  }
  return createHash("sha256")
    .update(`myco-device-fp-v1:${normalized}`)
    .digest("hex");
}

export interface RpcCapableAdmin {
  rpc(
    fn: "website_device_signup_status",
    args: {
      device_fp_hash: string;
      account_canonical_email: string;
      max_accounts?: number;
    }
  ): PromiseLike<{ data?: unknown; error?: unknown }>;
  rpc(
    fn: "register_website_device_signup",
    args: {
      device_fp_hash: string;
      account_canonical_email: string;
      account_email: string;
    }
  ): PromiseLike<{ data?: unknown; error?: unknown }>;
}

export async function checkWebsiteDeviceAllowance({
  admin,
  deviceFingerprint,
  email,
}: {
  admin?: RpcCapableAdmin | null;
  deviceFingerprint?: string | null;
  email: string;
}): Promise<{ allowed: true; fingerprintHash: string } | { allowed: false; fingerprintHash: string; error: string }> {
  const maxPerDevice = getMaxWebsiteTrialSignupsPerDevice();
  const fingerprintHash = hashWebsiteDeviceFingerprint(deviceFingerprint);
  if (maxPerDevice <= 0 || !fingerprintHash) {
    return { allowed: true, fingerprintHash };
  }

  const canonical = canonicalizeEmail(email);

  if (admin && typeof admin.rpc === "function") {
    try {
      const { data, error } = await admin.rpc("website_device_signup_status", {
        device_fp_hash: fingerprintHash,
        account_canonical_email: canonical,
        max_accounts: maxPerDevice,
      });
      if (!error && data === "blocked") {
        return { allowed: false, fingerprintHash, error: DEVICE_TRIAL_BLOCK_MESSAGE };
      }
      if (!error && data === "allowed") {
        return { allowed: true, fingerprintHash };
      }
    } catch {
      // Fall back to in-memory device guard when RPC is unavailable or unmigrated
    }
  }

  const seenEmails = deviceMemoryStore.get(fingerprintHash);
  if (seenEmails && !seenEmails.has(canonical) && seenEmails.size >= maxPerDevice) {
    return { allowed: false, fingerprintHash, error: DEVICE_TRIAL_BLOCK_MESSAGE };
  }

  return { allowed: true, fingerprintHash };
}

export async function recordWebsiteDeviceSignup({
  admin,
  deviceFingerprint,
  email,
}: {
  admin?: RpcCapableAdmin | null;
  deviceFingerprint?: string | null;
  email: string;
}): Promise<void> {
  const fingerprintHash = hashWebsiteDeviceFingerprint(deviceFingerprint);
  if (!fingerprintHash) {
    return;
  }

  const cleanEmail = email.trim().toLowerCase();
  const canonical = canonicalizeEmail(cleanEmail);

  const existing = deviceMemoryStore.get(fingerprintHash) ?? new Set<string>();
  existing.add(canonical);
  deviceMemoryStore.set(fingerprintHash, existing);

  if (admin && typeof admin.rpc === "function") {
    try {
      await admin.rpc("register_website_device_signup", {
        device_fp_hash: fingerprintHash,
        account_canonical_email: canonical,
        account_email: cleanEmail,
      });
    } catch {
      // Non-fatal if migration has not yet been applied
    }
  }
}

export function __resetDeviceMemoryForTests(): void {
  deviceMemoryStore.clear();
}
