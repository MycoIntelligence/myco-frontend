"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  BuddyAnimationState,
  BuddyMessageItem,
  BuddyMessageStatus,
  BuddySource,
  BuddySuggestion,
} from "./buddy-types";

export const BUDDY_SUGGESTIONS: BuddySuggestion[] = [
  { label: "What is Myco?", prompt: "What is Myco?" },
  {
    label: "How does Myco review pull requests?",
    prompt: "How does Myco review pull requests?",
  },
  {
    label: "How is Myco different from CodeRabbit?",
    prompt: "How is Myco different from CodeRabbit?",
  },
  {
    label: "How does cross-repository regression detection work?",
    prompt: "How does cross-repository regression detection work?",
  },
  { label: "How can I get started?", prompt: "How can I get started?" },
  {
    label: "What integrations does Myco support?",
    prompt: "What integrations does Myco support?",
  },
];

const SESSION_STORAGE_KEY = "myco-buddy-session-v1";
const GREETING_DISMISSED_KEY = "myco-buddy-greeting-dismissed-v1";
const IDLE_SLEEP_MS = 35_000;

type PersistedBuddySession = {
  messages: BuddyMessageItem[];
  minimized: boolean;
};

function createMessageId(): string {
  return `buddy-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function sanitizeSources(raw: unknown): BuddySource[] {
  if (!Array.isArray(raw)) return [];
  const valid: BuddySource[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const title = typeof rec.title === "string" ? rec.title.trim() : "";
    const rawHref =
      typeof rec.href === "string"
        ? rec.href.trim()
        : typeof rec.url === "string"
          ? rec.url.trim()
          : "";
    if (title && rawHref.startsWith("/") && !rawHref.startsWith("//")) {
      valid.push({ title, href: rawHref });
    }
  }
  return valid;
}

export function useBuddyState() {
  const [open, setOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [messages, setMessages] = useState<BuddyMessageItem[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [mascotState, setMascotState] = useState<BuddyAnimationState>("idle");
  const [showGreetingBubble, setShowGreetingBubble] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  const inFlightRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const stateTimerRef = useRef<number | null>(null);
  const sleepTimerRef = useRef<number | null>(null);

  const clearStateTimer = useCallback(() => {
    if (stateTimerRef.current !== null) {
      window.clearTimeout(stateTimerRef.current);
      stateTimerRef.current = null;
    }
  }, []);

  const resetSleepTimer = useCallback(() => {
    if (sleepTimerRef.current !== null) {
      window.clearTimeout(sleepTimerRef.current);
    }
    sleepTimerRef.current = window.setTimeout(() => {
      if (!inFlightRef.current) {
        setMascotState("sleeping");
      }
    }, IDLE_SLEEP_MS);
  }, []);

  const scheduleReturnToIdle = useCallback(
    (delayMs: number) => {
      clearStateTimer();
      stateTimerRef.current = window.setTimeout(() => {
        if (!inFlightRef.current) {
          setMascotState("idle");
        }
      }, delayMs);
    },
    [clearStateTimer]
  );

  // Hydrate conversation from sessionStorage without SSR mismatch.
  useEffect(() => {
    setHydrated(true);
    try {
      const saved = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<PersistedBuddySession>;
        if (Array.isArray(parsed.messages)) {
          setMessages(parsed.messages.slice(-40));
        }
        if (typeof parsed.minimized === "boolean") {
          setMinimized(parsed.minimized);
        }
      }
    } catch {
      // Ignore malformed sessionStorage
    }
    resetSleepTimer();
    return () => {
      clearStateTimer();
      if (sleepTimerRef.current !== null) {
        window.clearTimeout(sleepTimerRef.current);
      }
      abortRef.current?.abort();
    };
  }, [clearStateTimer, resetSleepTimer]);

  // Persist messages during the current session.
  useEffect(() => {
    if (!hydrated) return;
    try {
      const payload: PersistedBuddySession = {
        messages: messages.slice(-40),
        minimized,
      };
      window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [hydrated, messages, minimized]);

  // Show an occasional, dismissible greeting prompt once per session if unopened.
  useEffect(() => {
    if (!hydrated || open) return;
    try {
      if (window.sessionStorage.getItem(GREETING_DISMISSED_KEY) === "1") return;
    } catch {
      return;
    }
    const timer = window.setTimeout(() => {
      setShowGreetingBubble(true);
      setMascotState((prev) => (prev === "idle" || prev === "sleeping" ? "greeting" : prev));
      scheduleReturnToIdle(2000);
    }, 9000);
    return () => window.clearTimeout(timer);
  }, [hydrated, open, scheduleReturnToIdle]);

  const dismissGreeting = useCallback(() => {
    setShowGreetingBubble(false);
    try {
      window.sessionStorage.setItem(GREETING_DISMISSED_KEY, "1");
    } catch {
      // Ignore storage errors
    }
  }, []);

  const openWidget = useCallback(() => {
    setOpen(true);
    setMinimized(false);
    setShowGreetingBubble(false);
    try {
      window.sessionStorage.setItem(GREETING_DISMISSED_KEY, "1");
    } catch {
      // Ignore storage errors
    }
    if (!inFlightRef.current) {
      setMascotState("greeting");
      scheduleReturnToIdle(1700);
    }
    resetSleepTimer();
  }, [resetSleepTimer, scheduleReturnToIdle]);

  const minimizeWidget = useCallback(() => {
    setOpen(false);
    setMinimized(true);
    clearStateTimer();
    if (!inFlightRef.current) {
      setMascotState("idle");
    }
    resetSleepTimer();
  }, [clearStateTimer, resetSleepTimer]);

  const closeWidget = useCallback(() => {
    setOpen(false);
    setMinimized(false);
    clearStateTimer();
    if (!inFlightRef.current) {
      setMascotState("idle");
    }
    resetSleepTimer();
  }, [clearStateTimer, resetSleepTimer]);

  const handleInputChange = useCallback(
    (nextValue: string) => {
      setInput(nextValue);
      setErrorMessage("");
      resetSleepTimer();
      if (!inFlightRef.current) {
        if (nextValue.trim().length > 0) {
          setMascotState("curious");
          scheduleReturnToIdle(1800);
        } else {
          clearStateTimer();
          setMascotState("idle");
        }
      }
    },
    [clearStateTimer, resetSleepTimer, scheduleReturnToIdle]
  );

  const askQuestion = useCallback(
    async (rawQuestion: string) => {
      const trimmed = rawQuestion.trim();
      if (inFlightRef.current) return;
      if (trimmed.length < 2) {
        setErrorMessage("Please enter at least 2 characters.");
        return;
      }

      inFlightRef.current = true;
      setIsLoading(true);
      setErrorMessage("");
      setInput("");
      clearStateTimer();
      resetSleepTimer();
      setMascotState("thinking");

      const userMessage: BuddyMessageItem = {
        id: createMessageId(),
        role: "user",
        content: trimmed,
      };
      setMessages((prev) => [...prev, userMessage]);

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await fetch("/api/chat/ask", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question: trimmed }),
          signal: controller.signal,
        });

        const data = (await res.json().catch(() => null)) as {
          answer?: unknown;
          status?: unknown;
          sources?: unknown;
          error?: unknown;
        } | null;

        if (!res.ok || typeof data?.answer !== "string") {
          const fallback =
            typeof data?.error === "string"
              ? data.error
              : "I could not get an answer right now. Please try again.";
          setMascotState("error");
          scheduleReturnToIdle(2400);
          setMessages((prev) => [
            ...prev,
            {
              id: createMessageId(),
              role: "assistant",
              content: fallback,
              error: true,
              retryQuestion: trimmed,
            },
          ]);
          return;
        }

        // Transition through responding -> happy once the answer arrives.
        setMascotState("responding");
        const status: BuddyMessageStatus | undefined =
          data.status === "ANSWERED" ||
          data.status === "UNKNOWN" ||
          data.status === "CLARIFICATION_NEEDED"
            ? data.status
            : undefined;

        const assistantMessage: BuddyMessageItem = {
          id: createMessageId(),
          role: "assistant",
          content: data.answer,
          status,
          sources: sanitizeSources(data.sources),
        };
        setMessages((prev) => [...prev, assistantMessage]);

        stateTimerRef.current = window.setTimeout(() => {
          setMascotState(status === "UNKNOWN" ? "curious" : "happy");
          scheduleReturnToIdle(1800);
        }, 700);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          setMascotState("idle");
          return;
        }
        setMascotState("error");
        scheduleReturnToIdle(2400);
        setMessages((prev) => [
          ...prev,
          {
            id: createMessageId(),
            role: "assistant",
            content:
              "Unable to reach the Myco assistant right now. Please check your connection and try again.",
            error: true,
            retryQuestion: trimmed,
          },
        ]);
      } finally {
        inFlightRef.current = false;
        setIsLoading(false);
        resetSleepTimer();
      }
    },
    [clearStateTimer, resetSleepTimer, scheduleReturnToIdle]
  );

  const clearConversation = useCallback(() => {
    abortRef.current?.abort();
    inFlightRef.current = false;
    setIsLoading(false);
    setMessages([]);
    setErrorMessage("");
    setMascotState("idle");
    try {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    resetSleepTimer();
  }, [resetSleepTimer]);

  return {
    open,
    minimized,
    messages,
    input,
    isLoading,
    errorMessage,
    mascotState,
    showGreetingBubble,
    hydrated,
    openWidget,
    minimizeWidget,
    closeWidget,
    dismissGreeting,
    handleInputChange,
    askQuestion,
    clearConversation,
  };
}
