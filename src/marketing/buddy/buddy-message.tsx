"use client";

import React from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import type { BuddyMessageItem } from "./buddy-types";

type BuddyMessageProps = {
  message: BuddyMessageItem;
  isLoading: boolean;
  onRetry?: (question: string) => void;
};

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const tokenRegex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[([^\]]+)\]\((\/[^)\s]*)\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const full = match[0];
    if (full.startsWith("`") && full.endsWith("`")) {
      parts.push(
        <code key={`c-${key++}`} className="buddy-inline-code">
          {full.slice(1, -1)}
        </code>
      );
    } else if (full.startsWith("**") && full.endsWith("**")) {
      parts.push(<strong key={`b-${key++}`}>{full.slice(2, -2)}</strong>);
    } else if (full.startsWith("*") && full.endsWith("*")) {
      parts.push(<em key={`i-${key++}`}>{full.slice(1, -1)}</em>);
    } else if (match[2] && match[3] && !match[3].startsWith("//")) {
      parts.push(
        <Link key={`l-${key++}`} href={match[3]} className="buddy-inline-link">
          {match[2]}
        </Link>
      );
    } else {
      parts.push(full);
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function renderMarkdownSafe(content: string): React.ReactNode {
  const blocks = content.split(/(```[\s\S]*?```)/g);
  return blocks.map((block, blockIdx) => {
    if (block.startsWith("```") && block.endsWith("```")) {
      const inner = block.slice(3, -3).replace(/^[a-zA-Z0-9_-]+\n/, "");
      return (
        <pre key={`code-${blockIdx}`} className="buddy-code-block">
          <code>{inner}</code>
        </pre>
      );
    }

    const lines = block.split("\n");
    const nodes: React.ReactNode[] = [];
    let listItems: string[] = [];

    const flushList = (keyPrefix: string) => {
      if (listItems.length === 0) return;
      nodes.push(
        <ul key={`${keyPrefix}-ul`} className="buddy-md-list">
          {listItems.map((item, idx) => (
            <li key={`${keyPrefix}-li-${idx}`}>{renderInlineMarkdown(item)}</li>
          ))}
        </ul>
      );
      listItems = [];
    };

    lines.forEach((rawLine, lineIdx) => {
      const line = rawLine.trimEnd();
      const bulletMatch = line.match(/^\s*[-*]\s+(.+)$/);
      if (bulletMatch) {
        listItems.push(bulletMatch[1]);
        return;
      }
      flushList(`b-${blockIdx}-${lineIdx}`);
      if (!line.trim()) return;
      nodes.push(
        <p key={`p-${blockIdx}-${lineIdx}`} className="buddy-md-p">
          {renderInlineMarkdown(line)}
        </p>
      );
    });
    flushList(`b-${blockIdx}-end`);
    return <React.Fragment key={`blk-${blockIdx}`}>{nodes}</React.Fragment>;
  });
}

export function BuddyMessage({ message, isLoading, onRetry }: BuddyMessageProps) {
  const isUser = message.role === "user";

  return (
    <div
      className={`buddy-msg ${isUser ? "is-user" : "is-assistant"}${message.error ? " is-error" : ""}`}
    >
      <span className="buddy-msg-label">{isUser ? "You" : "Myco Buddy"}</span>
      <div className="buddy-msg-bubble">
        {isUser ? message.content : renderMarkdownSafe(message.content)}
      </div>

      {!isUser && message.sources && message.sources.length > 0 && (
        <div className="buddy-msg-sources">
          {message.sources.map((source, idx) => (
            <Link key={`${source.href}-${idx}`} href={source.href} className="buddy-source-link">
              {source.title} <span aria-hidden="true">-&gt;</span>
            </Link>
          ))}
        </div>
      )}

      {message.error && message.retryQuestion && onRetry && (
        <button
          type="button"
          className="buddy-retry-btn"
          disabled={isLoading}
          onClick={() => onRetry(message.retryQuestion!)}
        >
          <RefreshCw size={13} aria-hidden="true" />
          Try again
        </button>
      )}
    </div>
  );
}
