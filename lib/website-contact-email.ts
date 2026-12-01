import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Cryptographically verifies whether `user_metadata.myco_contact_email`
 * matches the HMAC-hashed local part of a `@myco-website.invalid` Auth email.
 */
export function verifyLegacySyntheticEmail(user: {
  email?: string | null;
  user_metadata?: Record<string, unknown>;
}): string {
  const key = process.env.WEBSITE_LOGIN_NAMESPACE_KEY;
  const rawAuthEmail = typeof user.email === "string" ? user.email.trim().toLowerCase() : "";
  const candidate =
    typeof user.user_metadata?.myco_contact_email === "string"
      ? user.user_metadata.myco_contact_email.trim().toLowerCase()
      : "";
  if (!key || !candidate || !rawAuthEmail.endsWith("@myco-website.invalid")) return "";
  const expectedHex = createHmac("sha256", key).update(candidate).digest("hex");
  const actualHex = rawAuthEmail.split("@")[0] || "";
  const expBuf = Buffer.from(expectedHex, "utf8");
  const actBuf = Buffer.from(actualHex, "utf8");
  return expBuf.length === actBuf.length && timingSafeEqual(expBuf, actBuf) ? candidate : "";
}
