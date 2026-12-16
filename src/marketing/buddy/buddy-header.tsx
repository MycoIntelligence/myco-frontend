"use client";

import { Minus, RotateCcw, X } from "lucide-react";
import { BuddyMascot } from "./buddy-mascot";
import type { BuddyAnimationState } from "./buddy-types";

type BuddyHeaderProps = {
  mascotState: BuddyAnimationState;
  isLoading: boolean;
  hasMessages: boolean;
  onMinimize: () => void;
  onClose: () => void;
  onClear: () => void;
};

function getStatusLabel(state: BuddyAnimationState, isLoading: boolean): string {
  if (isLoading || state === "thinking") return "Thinking...";
  if (state === "responding") return "Responding...";
  if (state === "error") return "Connection issue";
  return "Online · Myco assistant";
}

export function BuddyHeader({
  mascotState,
  isLoading,
  hasMessages,
  onMinimize,
  onClose,
  onClear,
}: BuddyHeaderProps) {
  return (
    <header className="buddy-header">
      <div className="buddy-header-identity">
        <span className="buddy-header-avatar">
          <BuddyMascot state={mascotState} size="sm" />
        </span>
        <div className="buddy-header-text">
          <strong className="buddy-header-title">Myco Buddy</strong>
          <span className="buddy-header-status">
            <span
              className={`buddy-status-dot${isLoading ? " is-busy" : ""}${mascotState === "error" ? " is-error" : ""}`}
              aria-hidden="true"
            />
            {getStatusLabel(mascotState, isLoading)}
          </span>
        </div>
      </div>

      <div className="buddy-header-actions">
        {hasMessages && (
          <button
            type="button"
            className="buddy-icon-btn"
            onClick={onClear}
            aria-label="Clear conversation"
            title="Clear conversation"
          >
            <RotateCcw size={15} aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          className="buddy-icon-btn"
          onClick={onMinimize}
          aria-label="Minimize Myco Buddy"
          title="Minimize"
        >
          <Minus size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="buddy-icon-btn"
          onClick={onClose}
          aria-label="Close Myco Buddy"
          title="Close"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
