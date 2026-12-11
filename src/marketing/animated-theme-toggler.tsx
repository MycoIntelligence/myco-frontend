"use client";

import { useRef } from "react";
import { flushSync } from "react-dom";
import { Moon, Sun } from "lucide-react";
import { useTheme, type MycoTheme } from "./theme-provider";

type ViewTransitionLike = {
  ready: Promise<void>;
  finished: Promise<void>;
};

export function AnimatedThemeToggler({ className }: { className?: string }) {
  const { theme, mounted, applyTheme } = useTheme();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const transitioningRef = useRef(false);

  const nextTheme: MycoTheme = theme === "dark" ? "light" : "dark";
  const label = mounted
    ? nextTheme === "light"
      ? "Switch to light mode"
      : "Switch to dark mode"
    : "Toggle colour theme";

  async function handleToggle() {
    if (transitioningRef.current) return;
    const button = buttonRef.current;
    const targetTheme: MycoTheme =
      (document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark") === "dark"
        ? "light"
        : "dark";

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const docWithTransition = document as Document & {
      startViewTransition?: (cb: () => void) => ViewTransitionLike;
    };

    if (
      reducedMotion ||
      !button ||
      typeof docWithTransition.startViewTransition !== "function"
    ) {
      applyTheme(targetTheme);
      return;
    }

    transitioningRef.current = true;
    const rect = button.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const xPct = (x / window.innerWidth) * 100;
    const yPct = (y / window.innerHeight) * 100;
    const maxRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );

    try {
      const transition = docWithTransition.startViewTransition(() => {
        flushSync(() => {
          applyTheme(targetTheme);
        });
      });

      await transition.ready;

      document.documentElement.animate(
        {
          clipPath: [
            `circle(0px at ${xPct}% ${yPct}%)`,
            `circle(${maxRadius}px at ${xPct}% ${yPct}%)`,
          ],
        },
        {
          duration: 500,
          easing: "ease-in-out",
          pseudoElement: "::view-transition-new(root)",
        }
      );

      await transition.finished;
    } catch {
      applyTheme(targetTheme);
    } finally {
      transitioningRef.current = false;
    }
  }

  return (
    <button
      ref={buttonRef}
      type="button"
      className={className ? `theme-toggle-btn ${className}` : "theme-toggle-btn"}
      aria-label={label}
      title={label}
      onClick={() => void handleToggle()}
    >
      <Sun className="theme-icon theme-icon-sun" size={16} aria-hidden="true" />
      <Moon className="theme-icon theme-icon-moon" size={16} aria-hidden="true" />
    </button>
  );
}
