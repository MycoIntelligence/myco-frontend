"use client";

import { useEffect, useRef } from "react";
import { ArrowUp } from "lucide-react";

type BuddyInputProps = {
  value: string;
  isLoading: boolean;
  errorMessage: string;
  autoFocus?: boolean;
  onChange: (value: string) => void;
  onSubmit: () => void;
};

export function BuddyInput({
  value,
  isLoading,
  errorMessage,
  autoFocus = false,
  onChange,
  onSubmit,
}: BuddyInputProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (autoFocus) {
      textareaRef.current?.focus();
    }
  }, [autoFocus]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  }, [value]);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!isLoading && value.trim()) {
      onSubmit();
    }
  };

  return (
    <form className="buddy-form" onSubmit={handleSubmit}>
      <label className="sr" htmlFor="myco-buddy-input">
        Ask Myco Buddy a question
      </label>
      <div className="buddy-compose">
        <textarea
          id="myco-buddy-input"
          ref={textareaRef}
          rows={1}
          maxLength={1000}
          value={value}
          placeholder="Ask Myco Buddy..."
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (!isLoading && value.trim()) {
                onSubmit();
              }
            }
          }}
        />
        <button
          type="submit"
          className="buddy-send-btn"
          aria-label="Send message"
          disabled={isLoading || !value.trim()}
        >
          <ArrowUp size={17} aria-hidden="true" />
        </button>
      </div>
      {errorMessage && (
        <p className="buddy-form-error" role="alert">
          {errorMessage}
        </p>
      )}
      <p className="buddy-disclaimer">
        Answers are grounded in verified Myco documentation.
      </p>
    </form>
  );
}
