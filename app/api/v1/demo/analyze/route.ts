import { NextRequest, NextResponse } from "next/server";
import { allowRequest, extractRequestIp } from "@/lib/request-security";

const MAX_ANALYZE_BODY_BYTES = 64 * 1024;

export async function POST(req: NextRequest) {
  const clientIp = extractRequestIp(req);
  if (!allowRequest("demo-analyze", 60, clientIp)) {
    return NextResponse.json(
      { success: false, message: "Too many requests. Please try again shortly." },
      { status: 429, headers: { "Retry-After": "60" } }
    );
  }

  const declaredLength = req.headers.get("content-length");
  if (declaredLength && (!/^\d+$/.test(declaredLength) || Number(declaredLength) > MAX_ANALYZE_BODY_BYTES)) {
    return NextResponse.json({ success: false, message: "Payload too large" }, { status: 413 });
  }

  let rawBody = "";
  if (req.body) {
    const reader = req.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > MAX_ANALYZE_BODY_BYTES) {
          await reader.cancel().catch(() => undefined);
          return NextResponse.json({ success: false, message: "Payload too large" }, { status: 413 });
        }
        chunks.push(value);
      }
      rawBody = Buffer.concat(chunks, totalBytes).toString("utf8");
    } catch {
      return NextResponse.json({ success: false, message: "Invalid payload" }, { status: 400 });
    }
  }

  if (rawBody.trim()) {
    try {
      const parsed = JSON.parse(rawBody);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return NextResponse.json({ success: false, message: "Invalid payload" }, { status: 400 });
      }
    } catch {
      return NextResponse.json({ success: false, message: "Invalid payload" }, { status: 400 });
    }
  }
  return NextResponse.json({
    success: true,
    routeExecuted: "STATIC_AST_ENGINE",
    summary: {
      totalFindings: 0,
      riskScore: 0,
      recommendation: "SAFE_TO_MERGE",
    },
    findings: [],
    quota: {
      remainingRuns: 5,
      maxRuns: 5,
      isExhausted: false,
    },
  });
}
