// Per-IP rate limiting (with global fallback cap) and bounded JSON reader.
const buckets = new Map<string, { count: number; expires: number }>();

export function extractRequestIp(request: Request): string {
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.startsWith("::ffff:") ? realIp.slice(7) : realIp;

  const vercelFwd = request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  if (vercelFwd) return vercelFwd.startsWith("::ffff:") ? vercelFwd.slice(7) : vercelFwd;

  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp.startsWith("::ffff:") ? cfIp.slice(7) : cfIp;

  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded.startsWith("::ffff:") ? forwarded.slice(7) : forwarded;

  return "unknown";
}

const MAX_BUCKETS = 10_000;

function cleanupExpiredBuckets(now: number): void {
  for (const [k, v] of buckets.entries()) {
    if (v.expires <= now) buckets.delete(k);
  }
}

function consumeBucket(key: string, limit: number): boolean {
  const now = Date.now();
  const current = buckets.get(key);
  if (!current || current.expires <= now) {
    if (!current && buckets.size >= MAX_BUCKETS) {
      cleanupExpiredBuckets(now);
      if (buckets.size >= MAX_BUCKETS) {
        const oldest = buckets.keys().next().value;
        if (oldest !== undefined) buckets.delete(oldest);
      }
    }
    buckets.set(key, { count: 1, expires: now + 60_000 });
    return true;
  }
  if (current.count >= limit) return false;
  current.count++;
  return true;
}

export function allowRequest(bucket: string, limit: number, clientKey?: string): boolean {
  const normalizedKey = clientKey?.trim();
  if (normalizedKey && normalizedKey !== "unknown") {
    if (!consumeBucket(`${bucket}:ip:${normalizedKey}`, limit)) {
      return false;
    }
    return consumeBucket(`${bucket}:global`, Math.max(limit * 10, 200));
  }
  return consumeBucket(bucket, limit);
}

export class RequestTooLarge extends Error {}

export async function readJsonLimited(request: Request, maxBytes: number): Promise<unknown> {
  const declared = request.headers.get("content-length");
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > maxBytes)) {
    throw new RequestTooLarge();
  }
  if (!request.body) throw new SyntaxError("Missing request body");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new RequestTooLarge();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}
