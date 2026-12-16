"use client";

import type { BuddySuggestion } from "./buddy-types";

type BuddySuggestionsProps = {
  suggestions: BuddySuggestion[];
  disabled: boolean;
  onSelect: (prompt: string) => void;
};

export function BuddySuggestions({
  suggestions,
  disabled,
  onSelect,
}: BuddySuggestionsProps) {
  return (
    <div className="buddy-suggestions" aria-label="Suggested questions">
      <span className="buddy-suggestions-label">Suggested questions</span>
      <div className="buddy-suggestions-list">
        {suggestions.map((item) => (
          <button
            key={item.prompt}
            type="button"
            className="buddy-suggestion-chip"
            disabled={disabled}
            onClick={() => onSelect(item.prompt)}
          >
            <span>{item.label}</span>
            <span className="buddy-suggestion-arrow" aria-hidden="true">
              &rarr;
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
