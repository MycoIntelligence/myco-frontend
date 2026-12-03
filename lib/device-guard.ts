import { createHash } from "node:crypto";
import { canonicalizeEmail } from "@/lib/email-policy";

export const DEVICE_TRIAL_BLOCK_MESSAGE =
  "A free trial account has already been created on this device. Please sign in to your existing workspace or contact support for team access.";

export const DEVICE_FINGERPRINT_REQUIRED_MESSAGE =
  "Unable to verify your browser device session. Refresh the page and try again.";

const DEVICE_FP_PATTERN = /^[a-z0-9_-]{16,128}$/;
const globalDeviceStore = globalThis as unknown as {
  __mycoDeviceMemoryStore?: Map<string, Set<string>>;
};
const deviceMemoryStore =
  globalDeviceStore.__mycoDeviceMemoryStore ??
  (globalDeviceStore.__mycoDeviceMemoryStore = new Map<string, Set<string>>());

const isProductionEnvironment = (): boolean =>
  process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production";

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
      max_accounts?: number;
    }
  ): PromiseLike<{ data?: unknown; error?: unknown }>;
}

export type DeviceAllowanceResult =
  | { allowed: true; fingerprintHash: string }
  | { allowed: false; fingerprintHash: string; error: string; unavailable?: boolean };

/** Maps a rejected device-guard check into a uniform HTTP status and error payload. */
export function getDeviceAllowanceHttpError(result: Extract<DeviceAllowanceResult, { allowed: false }>): {
  status: 400 | 409 | 503;
  code: "DEVICE_CHECK_UNAVAILABLE" | "DEVICE_TRIAL_ALREADY_USED" | "DEVICE_FINGERPRINT_REQUIRED";
  error: string;
} {
  if (result.unavailable) {
    return { status: 503, code: "DEVICE_CHECK_UNAVAILABLE", error: result.error };
  }
  return result.fingerprintHash
    ? { status: 409, code: "DEVICE_TRIAL_ALREADY_USED", error: result.error }
    : { status: 400, code: "DEVICE_FINGERPRINT_REQUIRED", error: result.error };
}

export async function checkWebsiteDeviceAllowance({
  admin,
  deviceFingerprint,
  email,
}: {
  admin?: RpcCapableAdmin | null;
  deviceFingerprint?: string | null;
  email: string;
}): Promise<DeviceAllowanceResult> {
  const maxPerDevice = getMaxWebsiteTrialSignupsPerDevice();
  const fingerprintHash = hashWebsiteDeviceFingerprint(deviceFingerprint);
  if (maxPerDevice <= 0) {
    return { allowed: true, fingerprintHash };
  }
  if (!fingerprintHash) {
    return {
      allowed: false,
      fingerprintHash: "",
      error: DEVICE_FINGERPRINT_REQUIRED_MESSAGE,
    };
  }

  const canonical = canonicalizeEmail(email);

  const prodUnavailableResult = {
    allowed: false as const,
    unavailable: true as const,
    fingerprintHash,
    error: "Unable to verify device trial eligibility right now. Please try again shortly.",
  };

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
      if (isProductionEnvironment()) {
        const msg = error
          ? String((error as { message?: string; code?: string }).message || (error as { code?: string }).code || "")
          : `unexpected RPC data: ${String(data)}`;
        console.error("[Website Device Guard] RPC verification failed:", msg);
        return prodUnavailableResult;
      }
    } catch (err) {
      if (isProductionEnvironment()) {
        console.error("[Website Device Guard] RPC threw unexpected error:", err);
        return prodUnavailableResult;
      }
      // Fall back to in-memory device guard in non-production when RPC is unmigrated or mocked
    }
  } else if (isProductionEnvironment()) {
    return prodUnavailableResult;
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
}): Promise<{ recorded: boolean; blocked?: boolean; error?: string }> {
  const maxPerDevice = getMaxWebsiteTrialSignupsPerDevice();
  const fingerprintHash = hashWebsiteDeviceFingerprint(deviceFingerprint);
  if (maxPerDevice <= 0) {
    return { recorded: true };
  }
  if (!fingerprintHash) {
    return { recorded: false, error: DEVICE_FINGERPRINT_REQUIRED_MESSAGE };
  }

  const cleanEmail = email.trim().toLowerCase();
  const canonical = canonicalizeEmail(cleanEmail);

  const isBlockedInMemory = () => {
    const existing = deviceMemoryStore.get(fingerprintHash);
    return Boolean(existing && !existing.has(canonical) && existing.size >= maxPerDevice);
  };

  const persistMemory = () => {
    const existing = deviceMemoryStore.get(fingerprintHash) ?? new Set<string>();
    existing.add(canonical);
    deviceMemoryStore.set(fingerprintHash, existing);
  };

  if (admin && typeof admin.rpc === "function") {
    try {
      const rpcRes = await admin.rpc("register_website_device_signup", {
        device_fp_hash: fingerprintHash,
        account_canonical_email: canonical,
        account_email: cleanEmail,
        max_accounts: maxPerDevice,
      });
      if (rpcRes?.error) {
        console.error("[Myco Device Guard] register_website_device_signup RPC error:", rpcRes.error);
        const rpcMessage =
          typeof rpcRes.error === "object" &&
          rpcRes.error !== null &&
          "message" in rpcRes.error &&
          typeof (rpcRes.error as { message?: unknown }).message === "string"
            ? (rpcRes.error as { message: string }).message
            : "";
        return {
          recorded: false,
          error: rpcMessage || "Failed to persist device signup record.",
        };
      }
      if (rpcRes?.data === "blocked") {
        return {
          recorded: false,
          blocked: true,
          error: DEVICE_TRIAL_BLOCK_MESSAGE,
        };
      }
      if (rpcRes?.data === "invalid") {
        return {
          recorded: false,
          error: DEVICE_FINGERPRINT_REQUIRED_MESSAGE,
        };
      }
      if (isProductionEnvironment() && rpcRes?.data !== "allowed") {
        return {
          recorded: false,
          error: "Failed to verify atomic device signup eligibility.",
        };
      }
      if (rpcRes?.data !== "allowed" && isBlockedInMemory()) {
        return {
          recorded: false,
          blocked: true,
          error: DEVICE_TRIAL_BLOCK_MESSAGE,
        };
      }
      persistMemory();
      return { recorded: true };
    } catch (err) {
      console.error("[Myco Device Guard] register_website_device_signup RPC threw:", err);
      return {
        recorded: false,
        error: err instanceof Error ? err.message : "Failed to persist device signup record.",
      };
    }
  } else if (isProductionEnvironment()) {
    return {
      recorded: false,
      error: "Unable to verify device trial eligibility right now. Please try again shortly.",
    };
  }

  if (isBlockedInMemory()) {
    return {
      recorded: false,
      blocked: true,
      error: DEVICE_TRIAL_BLOCK_MESSAGE,
    };
  }

  persistMemory();
  return { recorded: true };
}

export function __resetDeviceMemoryForTests(): void {
  deviceMemoryStore.clear();
}
