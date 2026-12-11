"use client";

import React, { useEffect } from "react";

export function Playground() {
  useEffect(() => {
    let isMounted = true;
    const cleanups: Array<() => void> = [];

    function loadScript(src: string): Promise<void> {
      return new Promise((resolve) => {
        const existing = document.querySelector(`script[data-script-id="${src}"]`) as HTMLScriptElement | null;
        if (existing) {
          if (existing.dataset.loaded === "true") {
            resolve();
            return;
          }
          const done = () => resolve();
          existing.addEventListener("load", done, { once: true });
          existing.addEventListener("error", done, { once: true });
          cleanups.push(() => {
            existing.removeEventListener("load", done);
            existing.removeEventListener("error", done);
          });
          return;
        }

        const script = document.createElement("script");
        script.dataset.scriptId = src;
        script.src = src;
        script.async = false;
        const onLoad = () => {
          script.dataset.loaded = "true";
          resolve();
        };
        const onError = () => resolve();
        script.addEventListener("load", onLoad, { once: true });
        script.addEventListener("error", onError, { once: true });
        cleanups.push(() => {
          script.removeEventListener("load", onLoad);
          script.removeEventListener("error", onError);
          if (script.dataset.loaded !== "true") {
            script.remove();
          }
        });
        document.body.appendChild(script);
      });
    }

    async function init() {
      try {
        if (!(window as any).THREE) {
          await loadScript("/static/js/three.min.js");
        }
        if (!isMounted) return;
        if (!(window as any).MycoIntelligenceCore) {
          await loadScript("/static/js/intelligence-core.js");
        }
        if (!isMounted) return;
        await loadScript("/static/js/playground.js");
      } catch (err) {
        console.warn("Playground initialization notice:", err);
      }
    }

    init();

    return () => {
      isMounted = false;
      for (const cleanup of cleanups) {
        cleanup();
      }
    };
  }, []);

  return <div id="playground-mount-target" style={{ display: "contents" }} />;
}
