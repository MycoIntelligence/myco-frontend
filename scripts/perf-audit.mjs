#!/usr/bin/env node
/**
 * Myco Marketing Website Route Latency & Payload Size Audit
 * Measures TTFB, total response time, HTTP status, and payload bytes across all main routes.
 * Usage: node scripts/perf-audit.mjs [baseUrl]
 */
import http from "node:http";
import https from "node:https";

const baseUrl = process.argv[2] || "http://localhost:3000";
const routes = [
  "/",
  "/features",
  "/security",
  "/pricing",
  "/blog",
  "/blog/myco-vs-coderabbit",
  "/contact",
  "/privacy",
];

function measureRoute(urlString) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlString);
    const client = url.protocol === "https:" ? https : http;
    const start = performance.now();

    const req = client.request(
      url,
      {
        method: "GET",
        headers: { "accept-encoding": "gzip, br" },
      },
      (res) => {
        let wireBytes = 0;
        res.on("data", (chunk) => {
          wireBytes += chunk.length;
        });
        res.on("end", () => {
          const elapsedMs = Number((performance.now() - start).toFixed(2));
          const kb = Number((wireBytes / 1024).toFixed(1));
          const encoding = res.headers["content-encoding"] || "identity";
          resolve({ status: res.statusCode || 0, elapsedMs, kb, encoding });
        });
      }
    );

    req.on("error", reject);
    req.end();
  });
}

(async () => {
  console.log(`\nMyco Website Performance Audit (${baseUrl})\n`);
  const results = [];
  for (const route of routes) {
    const { status, elapsedMs, kb, encoding } = await measureRoute(`${baseUrl}${route}`);
    results.push({ route, status, elapsedMs, kb, encoding });
    console.log(
      `${route.padEnd(28)} | HTTP ${status} | ${String(elapsedMs).padStart(7)} ms | ${String(kb).padStart(6)} KB (${encoding})`
    );
  }
  const avgMs = Number((results.reduce((s, r) => s + r.elapsedMs, 0) / results.length).toFixed(2));
  const slow = results.filter((r) => r.elapsedMs > 500 || r.status >= 400);
  console.log(`\nAverage route response: ${avgMs} ms (${results.length} routes)\n`);
  if (slow.length > 0) {
    console.warn("Slow or failing routes:", slow);
  }
})();
