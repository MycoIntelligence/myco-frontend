"use client";

let cachedFingerprintPromise: Promise<string> | null = null;

/**
 * Collects deterministic hardware and browser signals (Canvas, WebGL GPU,
 * CPU concurrency, screen geometry, and timezone) and hashes them locally
 * via WebCrypto SHA-256 without storing raw telemetry.
 */
export async function getBrowserDeviceFingerprint(): Promise<string> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return "";
  }
  if (cachedFingerprintPromise) {
    return cachedFingerprintPromise;
  }

  cachedFingerprintPromise = (async () => {
    try {
      const signals: string[] = [];

      try {
        const canvas = document.createElement("canvas");
        canvas.width = 240;
        canvas.height = 60;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.textBaseline = "top";
          ctx.font = "14px 'Arial'";
          ctx.fillStyle = "#f60";
          ctx.fillRect(10, 8, 90, 22);
          ctx.fillStyle = "#069";
          ctx.fillText("myco-fp-v1", 14, 12);
          ctx.fillStyle = "rgba(102, 204, 0, 0.7)";
          ctx.fillText("device-sig", 48, 30);
          signals.push(canvas.toDataURL());
        }
      } catch {
        // Ignore blocked canvas readback
      }

      try {
        const glCanvas = document.createElement("canvas");
        const gl =
          glCanvas.getContext("webgl") ||
          (glCanvas.getContext("experimental-webgl") as WebGLRenderingContext | null);
        if (gl) {
          const dbg = gl.getExtension("WEBGL_debug_renderer_info");
          if (dbg) {
            signals.push(String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || ""));
            signals.push(String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || ""));
          } else {
            signals.push(String(gl.getParameter(gl.VENDOR) || ""));
            signals.push(String(gl.getParameter(gl.RENDERER) || ""));
          }
        }
      } catch {
        // Ignore disabled WebGL contexts
      }

      const nav = typeof navigator !== "undefined" ? navigator : ({} as Partial<Navigator>);
      const scr = typeof screen !== "undefined" ? screen : ({} as Partial<Screen>);
      let tz = "";
      try {
        tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
      } catch {
        tz = "";
      }

      signals.push(
        String(nav.hardwareConcurrency || ""),
        String((nav as { deviceMemory?: number }).deviceMemory || ""),
        String(nav.platform || ""),
        String(nav.maxTouchPoints || 0),
        `${scr.width || 0}x${scr.height || 0}x${scr.colorDepth || 0}`,
        String(window.devicePixelRatio || 1),
        tz
      );

      const raw = signals.join("|");
      if (window.crypto?.subtle && typeof TextEncoder !== "undefined") {
        const encoded = new TextEncoder().encode(raw);
        const hashBuf = await window.crypto.subtle.digest("SHA-256", encoded);
        return Array.from(new Uint8Array(hashBuf))
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");
      }

      // Deterministic non-crypto fallback for environments without crypto.subtle
      let h1 = 0x811c9dc5;
      let h2 = 0xdeadbeef;
      for (let i = 0; i < raw.length; i += 1) {
        const ch = raw.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 0x01000193);
        h2 = Math.imul(h2 ^ (ch + i), 2654435761);
      }
      const p1 = (h1 >>> 0).toString(16).padStart(8, "0");
      const p2 = (h2 >>> 0).toString(16).padStart(8, "0");
      return `fb${p1}${p2}${p1}${p2}`.slice(0, 32);
    } catch {
      return "";
    }
  })();

  return cachedFingerprintPromise;
}

export function __resetBrowserDeviceFingerprintCacheForTests(): void {
  cachedFingerprintPromise = null;
}
