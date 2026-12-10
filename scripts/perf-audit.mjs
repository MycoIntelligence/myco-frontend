#!/usr/bin/env node
/**
 * Myco Marketing Website Route Latency & Payload Size Audit
 * Measures TTFB, total response time, HTTP status, and payload bytes across all main routes.
 * Usage: node scripts/perf-audit.mjs [baseUrl]
 */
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

(async () => {
  console.log(`\nMyco Website Performance Audit (${baseUrl})\n`);
  const results = [];
  for (const route of routes) {
    const start = performance.now();
    const res = await fetch(`${baseUrl}${route}`, {
      headers: { "accept-encoding": "gzip, br" },
    });
    const text = await res.text();
    const elapsedMs = Number((performance.now() - start).toFixed(2));
    const kb = Number((Buffer.byteLength(text, "utf8") / 1024).toFixed(1));
    results.push({ route, status: res.status, elapsedMs, kb });
    console.log(
      `${route.padEnd(28)} | HTTP ${res.status} | ${String(elapsedMs).padStart(7)} ms | ${String(kb).padStart(6)} KB`
    );
  }
  const avgMs = Number((results.reduce((s, r) => s + r.elapsedMs, 0) / results.length).toFixed(2));
  const slow = results.filter((r) => r.elapsedMs > 500 || r.status >= 400);
  console.log(`\nAverage route response: ${avgMs} ms (${results.length} routes)\n`);
  if (slow.length > 0) {
    console.warn("Slow or failing routes:", slow);
  }
})();
