"use client";

import { useEffect, useRef } from "react";
import dynamic from "next/dynamic";
import { motion, useReducedMotion } from "motion/react";
import { Minus, RotateCcw, X } from "lucide-react";
import { BuddyInput } from "./buddy-input";
import { BuddyMascot } from "./buddy-mascot";
import { BuddyMessage } from "./buddy-message";
import type { BuddyAnimationState, BuddyMessageItem } from "./buddy-types";

const DynamicBuddy3D = dynamic(() => import("./buddy-mascot-3d"), {
  ssr: false,
  loading: () => <BuddyMascot state="idle" size="md" />,
});

type BuddyChatProps = {
  mascotState: BuddyAnimationState;
  messages: BuddyMessageItem[];
  input: string;
  isLoading: boolean;
  errorMessage: string;
  onMinimize: () => void;
  onClose: () => void;
  onClear: () => void;
  onInputChange: (value: string) => void;
  onSubmit: (question: string) => void;
};

export function BuddyChat({
  mascotState,
  messages,
  input,
  isLoading,
  errorMessage,
  onMinimize,
  onClose,
  onClear,
  onInputChange,
  onSubmit,
}: BuddyChatProps) {
  const reduceMotion = useReducedMotion();
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: reduceMotion ? "auto" : "smooth" });
  }, [messages.length, isLoading, reduceMotion]);

  return (
    <motion.section
      className="buddy-panel"
      aria-label="Myco Buddy assistant"
      aria-describedby="buddy-welcome-desc"
      initial={reduceMotion ? { opacity: 1 } : { opacity: 0, y: 14, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.97 }}
      transition={{ duration: reduceMotion ? 0.08 : 0.22, ease: "easeOut" }}
    >
      <div
        ref={scrollRef}
        className="buddy-messages"
        role="log"
        aria-live="polite"
        aria-relevant="additions text"
      >
        <div className="buddy-welcome-card">
          <div className="buddy-welcome-mascot">
            <DynamicBuddy3D state={mascotState} size={68} interactive />
          </div>
          <div className="buddy-welcome-body">
            <div className="buddy-welcome-top">
              <span className="buddy-eyebrow">MYCO ASSISTANT</span>
              <div className="buddy-welcome-actions">
                {messages.length > 0 && (
                  <button
                    type="button"
                    className="buddy-icon-btn buddy-icon-btn--sm"
                    onClick={onClear}
                    aria-label="Clear conversation"
                    title="Clear conversation"
                  >
                    <RotateCcw size={13} aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  className="buddy-icon-btn buddy-icon-btn--sm"
                  onClick={onMinimize}
                  aria-label="Minimize Myco Buddy"
                  title="Minimize"
                >
                  <Minus size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="buddy-icon-btn buddy-icon-btn--sm"
                  onClick={onClose}
                  aria-label="Close Myco Buddy"
                  title="Close"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
            </div>
            <h2 className="buddy-welcome-title">Ask Myco Buddy anything</h2>
            <p id="buddy-welcome-desc" className="buddy-welcome-copy">
              Ask about PR review, cross-repo regression detection, integrations, or pricing.
            </p>
          </div>
        </div>

        {messages.map((message) => (
          <BuddyMessage
            key={message.id}
            message={message}
            isLoading={isLoading}
            onRetry={(question) => onSubmit(question)}
          />
        ))}

        {isLoading && (
          <div className="buddy-thinking" role="status">
            <span className="buddy-thinking-dots" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
            <span>Checking Myco knowledge</span>
            <span className="sr">, please wait</span>
          </div>
        )}
      </div>

      <BuddyInput
        value={input}
        isLoading={isLoading}
        errorMessage={errorMessage}
        autoFocus
        onChange={onInputChange}
        onSubmit={() => onSubmit(input)}
      />
    </motion.section>
  );
}

export default BuddyChat;
