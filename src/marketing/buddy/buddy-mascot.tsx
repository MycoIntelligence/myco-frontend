"use client";

import { motion, useReducedMotion } from "motion/react";
import type { BuddyAnimationState, BuddyMascotDriverProps } from "./buddy-types";

const SIZE_MAP = {
  sm: 34,
  md: 48,
  lg: 56,
} as const;

const STATE_TILT: Record<BuddyAnimationState, number> = {
  idle: 0,
  greeting: -4,
  curious: -9,
  thinking: 4,
  responding: 0,
  happy: 0,
  sleeping: 5,
  error: -6,
};

/**
 * Myco Buddy Mascot
 *
 * Temporary SVG + Motion implementation with a clearly defined Rive replacement point:
 * when a `.riv` asset is provided via `riveSrc` (alongside `@rive-app/react-canvas`),
 * swap the `<motion.svg>` block below for `<RiveComponent />` driven by `state`.
 */
export function BuddyMascot({
  state,
  size = "lg",
  className = "",
  // Reserved for future Rive (.riv) integration:
  // riveSrc,
  // riveStateMachine = "BuddyStateMachine",
}: BuddyMascotDriverProps) {
  const reduceMotion = useReducedMotion();
  const px = SIZE_MAP[size];
  const isSleeping = state === "sleeping";
  const isThinking = state === "thinking";
  const isResponding = state === "responding";
  const isHappy = state === "happy";
  const isGreeting = state === "greeting";
  const isError = state === "error";

  const floatAnimate = reduceMotion
    ? { y: 0, rotate: STATE_TILT[state] }
    : {
        y: isHappy ? [0, -5, 0] : isSleeping ? [0, 1.5, 0] : [0, -3, 0],
        rotate: STATE_TILT[state],
      };

  const floatTransition = reduceMotion
    ? { duration: 0 }
    : {
        y: {
          duration: isHappy ? 0.55 : isSleeping ? 4.2 : 3.1,
          repeat: Infinity,
          ease: "easeInOut" as const,
        },
        rotate: { duration: 0.3, ease: "easeOut" as const },
      };

  return (
    <motion.div
      className={`buddy-mascot buddy-mascot--${state} ${className}`.trim()}
      data-buddy-state={state}
      style={{ width: px, height: px }}
      animate={floatAnimate}
      transition={floatTransition}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 64 64"
        width={px}
        height={px}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id="buddy-shell-grad" x1="12" y1="8" x2="52" y2="56" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="65%" stopColor="#E6F1FC" />
            <stop offset="100%" stopColor="#CBE2FA" />
          </linearGradient>
          <linearGradient id="buddy-visor-grad" x1="16" y1="22" x2="48" y2="44" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#142132" />
            <stop offset="100%" stopColor="#090D14" />
          </linearGradient>
          <linearGradient id="buddy-accent-grad" x1="20" y1="6" x2="44" y2="18" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#B7DDFF" />
            <stop offset="100%" stopColor="#5CA4E6" />
          </linearGradient>
        </defs>

        {/* Soft ambient shadow */}
        <ellipse cx="32" cy="58.5" rx="14" ry="2.5" fill="currentColor" opacity="0.14" />

        {/* Antenna */}
        <motion.g
          animate={
            reduceMotion
              ? undefined
              : isGreeting
                ? { rotate: [0, 12, -8, 10, 0] }
                : isThinking
                  ? { y: [0, -1.5, 0] }
                  : undefined
          }
          transition={{ duration: 0.9, repeat: isGreeting || isThinking ? Infinity : 0 }}
          style={{ originX: "32px", originY: "15px" }}
        >
          <path d="M32 14V8.5" stroke="#7CB8F2" strokeWidth="2.4" strokeLinecap="round" />
          <circle
            cx="32"
            cy="7"
            r="3.2"
            fill={isError ? "#F59E0B" : "url(#buddy-accent-grad)"}
          />
        </motion.g>

        {/* Left ear / wave arm */}
        <motion.g
          animate={
            reduceMotion
              ? undefined
              : isGreeting
                ? { rotate: [0, -28, 10, -24, 0], y: [0, -3, 0] }
                : undefined
          }
          transition={{ duration: 1.1, repeat: isGreeting ? Infinity : 0, ease: "easeInOut" }}
          style={{ originX: "11px", originY: "35px" }}
        >
          <rect x="6.5" y="29" width="5.5" height="12" rx="2.75" fill="#9BCFFF" />
        </motion.g>

        {/* Right ear */}
        <rect x="52" y="29" width="5.5" height="12" rx="2.75" fill="#9BCFFF" />

        {/* Rounded soft robot head / body */}
        <rect
          x="11"
          y="14"
          width="42"
          height="39"
          rx="16"
          fill="url(#buddy-shell-grad)"
          stroke="#9BCFFF"
          strokeWidth="1.75"
        />

        {/* Inner visor */}
        <rect
          x="16.5"
          y="22.5"
          width="31"
          height="20"
          rx="9.5"
          fill="url(#buddy-visor-grad)"
          stroke={isError ? "#FBBF24" : "#355374"}
          strokeWidth="1.2"
        />

        {/* Eyes & expression */}
        {isSleeping ? (
          <g stroke="#9BCFFF" strokeWidth="2.1" strokeLinecap="round">
            <path d="M22.5 32.5C23.7 34.2 26.3 34.2 27.5 32.5" />
            <path d="M36.5 32.5C37.7 34.2 40.3 34.2 41.5 32.5" />
          </g>
        ) : isHappy ? (
          <g stroke="#B7DDFF" strokeWidth="2.3" strokeLinecap="round">
            <path d="M22 33.5C23.3 30.8 26.7 30.8 28 33.5" />
            <path d="M36 33.5C37.3 30.8 40.7 30.8 42 33.5" />
          </g>
        ) : isError ? (
          <g stroke="#FCD34D" strokeWidth="2.1" strokeLinecap="round">
            <path d="M22.5 30.5L27.5 33" />
            <path d="M41.5 30.5L36.5 33" />
            <circle cx="25" cy="34.5" r="1.4" fill="#FCD34D" stroke="none" />
            <circle cx="39" cy="34.5" r="1.4" fill="#FCD34D" stroke="none" />
          </g>
        ) : isThinking ? (
          <g>
            {[25, 32, 39].map((cx, idx) => (
              <motion.circle
                key={cx}
                cx={cx}
                cy={32.5}
                r={2.2}
                fill="#9BCFFF"
                animate={reduceMotion ? undefined : { opacity: [0.3, 1, 0.3], y: [0, -1.8, 0] }}
                transition={{
                  duration: 0.9,
                  repeat: Infinity,
                  delay: idx * 0.16,
                  ease: "easeInOut",
                }}
              />
            ))}
          </g>
        ) : (
          <motion.g
            animate={
              reduceMotion
                ? undefined
                : {
                    scaleY: [1, 1, 0.12, 1, 1],
                  }
            }
            transition={{
              duration: 4.4,
              repeat: Infinity,
              times: [0, 0.9, 0.94, 0.98, 1],
            }}
            style={{ originY: "32px" }}
          >
            <circle cx="25.2" cy="31.5" r={state === "curious" ? 3.1 : 2.7} fill="#9BCFFF" />
            <circle cx="38.8" cy="31.5" r={state === "curious" ? 3.1 : 2.7} fill="#9BCFFF" />
            <circle cx="26.1" cy="30.5" r="0.9" fill="#F6F8FC" />
            <circle cx="39.7" cy="30.5" r="0.9" fill="#F6F8FC" />
          </motion.g>
        )}

        {/* Talking / subtle smile indicator */}
        {isResponding ? (
          <g>
            {[28, 32, 36].map((x, idx) => (
              <motion.rect
                key={x}
                x={x - 1}
                y={37}
                width={2}
                height={3.2}
                rx={1}
                fill="#B7DDFF"
                animate={reduceMotion ? undefined : { scaleY: [0.6, 1.5, 0.6] }}
                transition={{ duration: 0.45, repeat: Infinity, delay: idx * 0.12 }}
                style={{ originY: "38.5px" }}
              />
            ))}
          </g>
        ) : !isThinking && !isSleeping && !isError ? (
          <path
            d="M28.5 37.5C30 39 34 39 35.5 37.5"
            stroke="#9BCFFF"
            strokeWidth="1.7"
            strokeLinecap="round"
            opacity="0.85"
          />
        ) : null}

        {/* Subtle chest / base accent */}
        <rect x="26" y="47" width="12" height="2.4" rx="1.2" fill="#9BCFFF" opacity="0.65" />
      </svg>

      {isSleeping && (
        <span className="buddy-sleep-z" aria-hidden="true">
          z
        </span>
      )}
    </motion.div>
  );
}
